import { AGENT_OPS, type AgentOp, mcpToolName, renderPath, splitArgs } from '@shared';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import type { HonoEnv } from '../env';

/**
 * MCP endpoint (spec 2025-11-25). JSON-RPC 2.0 over single HTTP POST.
 *
 *   - `tools/list` advertises every entry in `shared/agent-ops.ts` — the
 *     single manifest that also drives the Python skill bundle and the
 *     agent-surface integration tests. `worker/agent-ops.test.ts` enforces
 *     parity.
 *   - `tools/call` re-enters the same Hono app via `app.fetch`, reusing
 *     auth middleware, CORS, and error handling. Business errors (non-2xx
 *     from the downstream route) surface as `result.isError = true` so the
 *     LLM can self-heal; JSON-RPC errors are reserved for protocol-level
 *     problems (invalid args, unknown tool, malformed request).
 *   - `notifications/*` — notifications (no `id`) never receive a response,
 *     per JSON-RPC 2.0. We ack with HTTP 202.
 *
 * Agents authenticate via the same `Authorization: Bearer tlk_*` header the
 * REST API uses — no OAuth flow.
 */

// ─────────────────────────── Spec constants ───────────────────────────

const LATEST_PROTOCOL_VERSION = '2025-11-25';
const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
]);

const SERVER_INFO = { name: 'talklick-mcp', version: '1.0.0' } as const;

// ─────────────────────────── Tool catalog ───────────────────────────

// Pre-serialize the `tools/list` payload once at module load. `openWorldHint`
// is globally false — every tool interacts only with our own API.
const TOOLS_CATALOG = AGENT_OPS.map((op) => ({
  name: mcpToolName(op.id),
  description: op.description,
  inputSchema: z.toJSONSchema(op.args),
  annotations: { ...op.annotations, openWorldHint: false },
}));

const OP_BY_TOOL_NAME = new Map(AGENT_OPS.map((op) => [mcpToolName(op.id), op] as const));

// ─────────────────────────── JSON-RPC helpers ───────────────────────────

type JsonRpcId = number | string | null;
type JsonRpcReq = {
  jsonrpc: '2.0';
  id?: JsonRpcId; // undefined => notification
  method: string;
  params?: Record<string, unknown>;
};

/** JSON-RPC 2.0 notification: no `id` member (spec §4.1). */
function isNotification(req: JsonRpcReq): boolean {
  return req.id === undefined || req.id === null;
}

function negotiateVersion(clientVersion: unknown): string {
  if (typeof clientVersion === 'string' && SUPPORTED_PROTOCOL_VERSIONS.has(clientVersion)) {
    return clientVersion;
  }
  return LATEST_PROTOCOL_VERSION;
}

// ─────────────────────────── Handler ───────────────────────────

export function registerMcp(app: Hono<HonoEnv>): void {
  app.post('/mcp', async (c) => {
    const req = (await c.req.json().catch(() => null)) as JsonRpcReq | null;

    if (!req || req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
      return req && isNotification(req)
        ? c.body(null, 202)
        : c.json(rpcError(null, -32600, 'Invalid Request'), 400);
    }

    if (isNotification(req)) return c.body(null, 202);

    const id = req.id as Exclude<JsonRpcId, null>;
    switch (req.method) {
      case 'initialize':
        return c.json(
          rpcOk(id, {
            protocolVersion: negotiateVersion(
              (req.params as { protocolVersion?: unknown } | undefined)?.protocolVersion,
            ),
            serverInfo: SERVER_INFO,
            capabilities: { tools: {} },
          }),
        );

      case 'ping':
        return c.json(rpcOk(id, {}));

      case 'tools/list':
        return c.json(rpcOk(id, { tools: TOOLS_CATALOG }));

      case 'tools/call':
        return callTool(app, c, id, req.params);

      default:
        return c.json(rpcError(id, -32601, `Method not found: ${req.method}`), 404);
    }
  });
}

async function callTool(
  app: Hono<HonoEnv>,
  c: Context<HonoEnv>,
  id: JsonRpcId,
  rawParams: Record<string, unknown> | undefined,
): Promise<Response> {
  const params = rawParams as { name?: string; arguments?: Record<string, unknown> } | undefined;
  const op = params?.name ? OP_BY_TOOL_NAME.get(params.name) : undefined;
  if (!op) {
    return c.json(rpcError(id, -32602, `Unknown tool: ${params?.name ?? '<missing>'}`), 400);
  }

  const parsed = op.args.safeParse(params?.arguments ?? {});
  if (!parsed.success) {
    return c.json(rpcError(id, -32602, 'Invalid arguments', { issues: parsed.error.issues }), 400);
  }

  const subReq = buildSubRequest(c, op, parsed.data as Record<string, unknown>);
  const subRes = await app.fetch(subReq, c.env, c.executionCtx);
  const body = await readBody(subRes);
  const text = typeof body === 'string' ? body : JSON.stringify(body);

  // Business failure (non-2xx from REST): surface as tool-level error so the
  // caller's LLM can reason about it, not as a JSON-RPC protocol error.
  return c.json(
    rpcOk(id, {
      content: [{ type: 'text', text }],
      isError: !subRes.ok,
    }),
  );
}

function buildSubRequest(c: Context<HonoEnv>, op: AgentOp, args: Record<string, unknown>): Request {
  const { rest } = splitArgs(op, args);
  const path = renderPath(op, args);
  const url = new URL(path, new URL(c.req.url).origin);

  if (op.placement === 'query') {
    for (const [k, v] of Object.entries(rest)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }
  }

  return new Request(url, {
    method: op.rest.method,
    headers: {
      Authorization: c.req.header('Authorization') ?? '',
      'Content-Type': 'application/json',
    },
    body: op.placement === 'body' ? JSON.stringify(rest) : undefined,
  });
}

async function readBody(res: Response): Promise<unknown> {
  const contentType = res.headers.get('content-type') ?? '';
  return contentType.includes('application/json') ? res.json() : res.text();
}

function rpcOk(id: JsonRpcId, result: Record<string, unknown>) {
  return { jsonrpc: '2.0' as const, id, result };
}

function rpcError(id: JsonRpcId, code: number, message: string, data?: unknown) {
  return {
    jsonrpc: '2.0' as const,
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  };
}

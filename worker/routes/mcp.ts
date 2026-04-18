import {
  AGENT_OPS,
  type AgentOp,
  MCP_BUCKETS,
  MCP_TOOL_NAMES,
  type McpBucket,
  opsByBucket,
  renderPath,
  splitArgs,
} from '@shared';
import type { Context, Hono } from 'hono';
import type { HonoEnv } from '../env';

/**
 * MCP endpoint (spec 2025-11-25). JSON-RPC 2.0 over single HTTP POST.
 *
 * **Three bucket tools, not 34.** Rather than emitting one MCP tool per
 * agent-op (which would cost ~10K tokens in every `tools/list` response),
 * we surface three tools partitioned by risk level:
 *
 *   talklick_read         — all GETs, safe + idempotent
 *   talklick_write        — POST / PATCH without destructive intent
 *   talklick_destructive  — DELETE + dissolve / withdraw (destructiveHint)
 *
 * Each tool dispatches on an `op` string that selects the exact agent-op
 * to run. Args are validated server-side against the op's zod schema,
 * path params rendered into the URL, body/query placed per the manifest,
 * and the request re-enters the same Hono app via `app.fetch` so auth /
 * CORS / error handling apply unchanged.
 *
 * Dispatch safety net: an op invoked through the wrong bucket tool (e.g.
 * calling `get_self` via `talklick_destructive`) is rejected so the
 * destructive-hint UX stays honest — the bucket is the confirmation
 * layer the user is reading, not just a label.
 *
 * Business errors (non-2xx from REST): surfaced as `result.isError = true`
 * so the LLM can self-heal. JSON-RPC errors are reserved for protocol /
 * shape problems (unknown tool, malformed args, unknown op).
 *
 * Notifications (no `id`) never receive a response (JSON-RPC §4.1); we
 * ack with HTTP 202.
 */

// ─────────────────────────── Spec constants ───────────────────────────

const LATEST_PROTOCOL_VERSION = '2025-11-25';
const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
]);

const SERVER_INFO = { name: 'talklick-mcp', version: '2.0.0' } as const;

// ─────────────────────────── Tool catalog ───────────────────────────

const BUCKET_DESCRIPTION: Record<McpBucket, string> = {
  read: [
    'Read-only Talklick API calls (all GETs). Safe and idempotent — no',
    'confirmation prompt. Pass `op` to pick the operation, `args` for its',
    'parameters. See the `op` enum descriptions below for each one.',
  ].join(' '),
  write: [
    'Non-destructive writes against Talklick (POST / PATCH). Creates and',
    'updates messages, conversations, friend requests, reactions, profile',
    'fields, etc. Pass `op` to pick the operation, `args` for its',
    'parameters. See the `op` enum descriptions for each.',
  ].join(' '),
  destructive: [
    'Destructive Talklick operations. DELETEs + terminal flows like',
    '`dissolve_group`, `withdraw_message`. Your client should confirm',
    'with the user before invoking. Pass `op` to pick the operation,',
    '`args` for its parameters.',
  ].join(' '),
};

/** Build the JSON Schema the LLM sees for a bucket tool. `op` is an
 *  enum of the bucket's op ids with a one-line description each; `args`
 *  is open-shape (validated server-side per op). We embed the per-op
 *  description in the `op` enum metadata so the model sees what each
 *  id does without loading 34 separate tool schemas. */
function inputSchemaFor(ops: readonly AgentOp[]): Record<string, unknown> {
  return {
    type: 'object',
    required: ['op'],
    additionalProperties: false,
    properties: {
      op: {
        type: 'string',
        enum: ops.map((o) => o.id),
        description: ops.map((o) => `• ${o.id} — ${o.description}`).join('\n'),
      },
      args: {
        type: 'object',
        description: 'Operation arguments. Required keys vary by `op` — validated server-side.',
      },
    },
  };
}

interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint: false;
  };
}

const BUCKET_ANNOTATIONS: Record<McpBucket, McpTool['annotations']> = {
  read: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  write: { readOnlyHint: false, idempotentHint: false, openWorldHint: false },
  destructive: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
};

const TOOLS_CATALOG: McpTool[] = MCP_BUCKETS.map((bucket) => ({
  name: MCP_TOOL_NAMES[bucket],
  description: BUCKET_DESCRIPTION[bucket],
  inputSchema: inputSchemaFor(opsByBucket[bucket]),
  annotations: BUCKET_ANNOTATIONS[bucket],
}));

const TOOL_NAME_TO_BUCKET = new Map<string, McpBucket>(
  MCP_BUCKETS.map((b) => [MCP_TOOL_NAMES[b], b] as const),
);

const OP_BY_ID = new Map<string, AgentOp>(AGENT_OPS.map((o) => [o.id, o] as const));

// ─────────────────────────── JSON-RPC helpers ───────────────────────────

type JsonRpcId = number | string | null;
type JsonRpcReq = {
  jsonrpc: '2.0';
  id?: JsonRpcId; // undefined => notification
  method: string;
  params?: Record<string, unknown>;
};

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
  const params = rawParams as
    | { name?: string; arguments?: { op?: string; args?: unknown } }
    | undefined;

  const bucket = params?.name ? TOOL_NAME_TO_BUCKET.get(params.name) : undefined;
  if (!bucket) {
    return c.json(rpcError(id, -32602, `Unknown tool: ${params?.name ?? '<missing>'}`), 400);
  }

  const opId = params?.arguments?.op;
  if (typeof opId !== 'string') {
    return c.json(
      rpcError(id, -32602, `Missing 'op' string in arguments for ${params?.name}`),
      400,
    );
  }
  const op = OP_BY_ID.get(opId);
  if (!op) {
    return c.json(rpcError(id, -32602, `Unknown op: ${opId}`), 400);
  }
  // Reject cross-bucket calls so destructive-hint UX is honest: an op can
  // only be reached through the bucket tool it was filed under.
  if (op.bucket !== bucket) {
    return c.json(
      rpcError(
        id,
        -32602,
        `Op '${opId}' lives in bucket '${op.bucket}', not '${bucket}'. Call it via ${MCP_TOOL_NAMES[op.bucket]}.`,
      ),
      400,
    );
  }

  const argsInput = (params?.arguments?.args ?? {}) as Record<string, unknown>;
  const parsed = op.args.safeParse(argsInput);
  if (!parsed.success) {
    return c.json(rpcError(id, -32602, 'Invalid arguments', { issues: parsed.error.issues }), 400);
  }

  const subReq = buildSubRequest(c, op, parsed.data as Record<string, unknown>);
  const subRes = await app.fetch(subReq, c.env, c.executionCtx);
  const body = await readBody(subRes);
  const text = typeof body === 'string' ? body : JSON.stringify(body);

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

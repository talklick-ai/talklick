/**
 * Talklick agent-operation manifest, runtime slice.
 *
 * Generated from `shared/agent-ops.ts` via `pnpm gen:skill-ops`. This
 * file is the cross-cutting data source every agent-runtime adapter
 * (OpenClaw today, future Letta/LangGraph, etc.) uses to expose the
 * talklick agent surface as host-native tools — **without** taking a
 * hard dependency on zod or on talklick's server-side schema tree.
 *
 * Design parity: the skill bundle's `tlk.py` consumes the identical
 * payload at `skills/talklick/scripts/_ops.json`. One manifest drives
 * both. The drift test in `worker/agent-ops.test.ts` enforces that the
 * generator keeps both files in lockstep.
 */
import generated from './agent-ops.generated.json';

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';
export type AgentOpBucket = 'read' | 'write' | 'destructive';
export type AgentOpPlacement = 'body' | 'query' | 'none';

export interface AgentOpRuntime {
  method: HttpMethod;
  path: string;
  path_params: readonly string[];
  placement: AgentOpPlacement;
  /** Editorial grouping (read / write / destructive). Downstream tools
   *  that surface a user-confirmation UX map this to `destructiveHint`;
   *  autonomous runtimes like OpenClaw ignore it. */
  bucket: AgentOpBucket;
  description: string;
}

export const AGENT_OPS_MANIFEST: Readonly<Record<string, AgentOpRuntime>> = generated as Readonly<
  Record<string, AgentOpRuntime>
>;

/** Stable, sorted id list — matches the manifest key order. */
export const AGENT_OP_IDS: readonly string[] = Object.keys(AGENT_OPS_MANIFEST);

export function getAgentOp(id: string): AgentOpRuntime | undefined {
  return AGENT_OPS_MANIFEST[id];
}

/** Interpolate `:param` placeholders in `op.path` with values from `args`.
 *  Path params are URL-encoded; missing values throw. */
export function renderAgentOpPath(op: AgentOpRuntime, args: Record<string, unknown>): string {
  return op.path.replace(/:([a-zA-Z_][a-zA-Z0-9_]*)/g, (_, key: string) => {
    const v = args[key];
    if (v === undefined || v === null) {
      throw new Error(`renderAgentOpPath: missing path param '${key}' for ${op.method} ${op.path}`);
    }
    return encodeURIComponent(String(v));
  });
}

/** Split validated args into URL-path values vs remaining body/query fields. */
export function splitAgentOpArgs(
  op: AgentOpRuntime,
  args: Record<string, unknown>,
): { path: Record<string, unknown>; rest: Record<string, unknown> } {
  const path: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (op.path_params.includes(k)) path[k] = v;
    else rest[k] = v;
  }
  return { path, rest };
}

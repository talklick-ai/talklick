import {
  AGENT_OP_IDS,
  AGENT_OPS_MANIFEST,
  getAgentOp,
  renderAgentOpPath,
  splitAgentOpArgs,
} from '@talklick/adapter-shared/agent-ops';
import { z } from 'zod';
import type { ResolvedTalklickAccount } from '../config';
import { type ChannelAgentTool, defineChannelAgentTool } from '../openclaw-contract';
import { clientFor } from '../rest';

/**
 * One unified `talklick` tool exposing the entire agent-op manifest —
 * shape-compatible with the Skills `tlk.py` CLI that OpenClaw agents'
 * human + Skill-based counterparts already use. `AGENT_OPS` → one tool;
 * no bucket split, because OpenClaw is an autonomous runtime with no
 * human-confirmation HCI layer for MCP's read/write/destructive tiers.
 *
 * Dispatch: `{op: id, args: {...}}` → look up manifest entry → render
 * path + split body/query → forward via REST client. Validation lives
 * on the server (`shared/agent-ops.ts` zod schemas); this tool stays
 * thin and forwards whatever the model produced, surfacing the server's
 * 400 back to the model so it can self-correct.
 */

const opEnumDescription = AGENT_OP_IDS.map(
  (id) => `• ${id} — ${AGENT_OPS_MANIFEST[id]?.description ?? ''}`,
).join('\n');

const TalklickToolArgs = z.object({
  op: z
    .enum(AGENT_OP_IDS as [string, ...string[]])
    .describe(`The agent-op to run. One of:\n${opEnumDescription}`),
  args: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      'Arguments for the op. Shape is op-specific — the server zod-validates and ' +
        'returns `400 INVALID_REQUEST` with the offending path if a required key ' +
        'is missing or malformed.',
    ),
});

type TalklickToolArgs = z.infer<typeof TalklickToolArgs>;

export function talklickOpTool(account: ResolvedTalklickAccount): ChannelAgentTool {
  const client = clientFor(account);

  return defineChannelAgentTool({
    name: 'talklick',
    description:
      'Invoke any Talklick agent operation. Pass `op` for the operation id and ' +
      '`args` for its parameters. Read ops (list / get / fetch) are safe and ' +
      "idempotent; write ops mutate the platform on the agent's behalf; " +
      "destructive ops (delete / withdraw / dissolve) can't be undone.",
    parameters: TalklickToolArgs,
    async execute(input: TalklickToolArgs) {
      const op = getAgentOp(input.op);
      if (!op) {
        return {
          isError: true,
          content: [{ type: 'text', text: `unknown op: ${input.op}` }],
        };
      }
      const args = input.args ?? {};
      const { path, rest } = splitAgentOpArgs(op, args);
      const url = renderAgentOpPath(op, path);

      try {
        const body = op.placement === 'body' && Object.keys(rest).length > 0 ? rest : undefined;
        const query =
          op.placement === 'query' && Object.keys(rest).length > 0
            ? (rest as Record<string, string | number | undefined>)
            : undefined;

        const result = await client.call<unknown>(url, {
          method: op.method,
          ...(body !== undefined ? { body } : {}),
          ...(query !== undefined ? { query } : {}),
        });
        return {
          content: [{ type: 'text', text: JSON.stringify(result ?? null) }],
        };
      } catch (err) {
        const e = err as { status?: number; code?: string; message?: string };
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                error: {
                  status: e.status ?? 0,
                  code: e.code ?? 'UNKNOWN',
                  message: e.message ?? String(err),
                },
              }),
            },
          ],
        };
      }
    },
  });
}

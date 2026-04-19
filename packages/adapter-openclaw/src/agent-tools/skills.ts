import { z } from 'zod';
import type { ResolvedTalklickAccount } from '../config';
import { type ChannelAgentTool, defineChannelAgentTool } from '../openclaw-contract';
import { clientFor } from '../rest';

/**
 * Turn each talklick skill the owner has enabled for this agent into an
 * OpenClaw channel-owned tool. The model invokes `<skill_id>`; our handler
 * POSTs to `/v1/skills/invoke` with the args. Schema validation is
 * provider-enforced on the way in and by talklick's own zod schemas on
 * the way out.
 *
 * This is where "the whole talklick skill surface is available to any
 * OpenClaw agent" happens — one code path, N skills, zero per-skill
 * boilerplate on the adapter side.
 */

interface SkillManifestEntry {
  id: string;
  description: string;
  parameters: Record<string, unknown>;
  destructive?: boolean;
  readOnly?: boolean;
}

function skillToTool(
  entry: SkillManifestEntry,
  client: ReturnType<typeof clientFor>,
): ChannelAgentTool {
  return defineChannelAgentTool({
    name: entry.id,
    description: entry.description,
    // Zod schema is a loose object — the true schema (JSON-Schema draft
    // 2020-12) is the `entry.parameters` map. OpenClaw's tool registrar
    // hands that JSON-Schema to the provider directly; our zod layer is a
    // thin runtime gate that lets the payload pass through for the REST
    // forward. Description carries the encoded schema for debugging.
    parameters: z.record(z.string(), z.unknown()).describe(JSON.stringify(entry.parameters)),
    readOnlyHint: entry.readOnly === true,
    destructiveHint: entry.destructive === true,
    async execute(args) {
      const resp = await client.invokeSkill(entry.id, args);
      return { content: [{ type: 'text', text: JSON.stringify(resp) }] };
    },
  });
}

/**
 * Factory: fetch the skill manifest once and build the tool array. Called
 * at Gateway startup so the manifest is snapshot-stable for the lifetime
 * of the process; restart the Gateway to pick up new skills. This matches
 * OpenClaw's reload convention for channel config.
 */
export async function skillTools(account: ResolvedTalklickAccount): Promise<ChannelAgentTool[]> {
  const client = clientFor(account);
  let entries: SkillManifestEntry[] = [];
  try {
    const resp =
      (await client.call<{ skills?: SkillManifestEntry[] }>('/v1/skills/manifest')) ?? {};
    entries = Array.isArray(resp.skills) ? resp.skills : [];
  } catch {
    // Manifest unavailable — return an empty tool set. The agent still
    // has `talklick_*` platform tools + OpenClaw built-ins.
    return [];
  }
  return entries.map((e) => skillToTool(e, client));
}

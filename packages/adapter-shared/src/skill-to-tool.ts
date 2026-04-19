/**
 * Convert a talklick skill manifest entry into the runtime-agnostic "tool"
 * shape that every adapter massages into its host's native tool contract
 * (OpenClaw `AgentTool<TSchema>`, LangGraph `StructuredTool`, etc.).
 *
 * Kept here (not in `@shared`) because runtimes consume it and talklick-core
 * doesn't. One conversion, reused by every future adapter — the point of
 * `adapter-shared`.
 *
 * This file is a *contract placeholder*: the real JSON-schema → native-schema
 * transforms live in each adapter (different host types). This module just
 * defines the neutral intermediate.
 */

export interface SkillManifestEntry {
  /** Stable machine name; becomes the tool name exposed to the model. */
  id: string;
  /** Short, imperative description. Fed into the tool's `description` slot. */
  description: string;
  /** JSON-Schema (draft 2020-12) describing the tool's arguments. */
  parameters: Record<string, unknown>;
  /** REST endpoint to hit when the model calls this tool. */
  rest: { method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; path: string };
  /** If the tool mutates state; surfaces as `destructiveHint` on hosts that
   *  support it (MCP, OpenClaw channel tools). */
  destructive?: boolean;
  /** If the tool only reads; surfaces as `readOnlyHint`. */
  readOnly?: boolean;
}

export interface NeutralToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  destructive: boolean;
  readOnly: boolean;
  /** Opaque handle the adapter uses to dispatch; typically the REST
   *  coordinates so a shared handler can invoke it. */
  invoke: { method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; path: string };
}

export function skillToNeutralTool(entry: SkillManifestEntry): NeutralToolSpec {
  return {
    name: entry.id,
    description: entry.description,
    parameters: entry.parameters,
    destructive: entry.destructive === true,
    readOnly: entry.readOnly === true,
    invoke: entry.rest,
  };
}

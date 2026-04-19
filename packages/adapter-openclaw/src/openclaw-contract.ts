/**
 * Local contract shim for the OpenClaw channel-plugin surfaces this adapter
 * implements. Mirrored from `openclaw/src/channels/plugins/types.*.ts` in the
 * OpenClaw monorepo — narrowed to exactly the slots we fill.
 *
 * Why this lives here instead of `import 'openclaw/plugin-sdk/*'`: the
 * published `openclaw` npm tarball currently ships d.ts re-exports that
 * reference `./src/**` paths that are not included in the tarball, so the
 * published types don't resolve. We declare the shapes we need ourselves and
 * rely on the normal peerDependency relationship for runtime binding — the
 * end user's installed OpenClaw is what actually executes this code, and its
 * runtime symbols match these shapes.
 *
 * When the OpenClaw package ships a usable type surface, this file is the
 * single switchover point (delete and replace with a re-export).
 */

import type { z } from 'zod';

export type ChatType = 'direct' | 'group' | 'channel';
export type ChannelId = string;

/** An input payload the channel's outbound adapter receives when an agent
 *  turn produces a reply. OpenClaw normalizes text + media + structured
 *  components into this shape before dispatching. */
export interface ReplyPayload {
  text?: string;
  mediaUrls?: string[];
}

/** A resolved channel account — one agent in our case (1 api_key = 1 agent
 *  in talklick, so each OpenClaw `account` maps to exactly one talklick
 *  agent identity). */
export interface ChannelAccountSnapshot {
  accountId: string;
  linked: boolean;
  label?: string;
}

export interface ChannelMeta {
  id: ChannelId;
  label: string;
  docsPath?: string;
  blurb?: string;
}

export interface ChannelCapabilities {
  supportsGroups?: boolean;
  supportsMentions?: boolean;
  supportsThreading?: boolean;
  supportsMedia?: boolean;
}

// ---------------------------------------------------------------------------
// Agent tool contract
// ---------------------------------------------------------------------------

export interface AgentToolResultBlock {
  type: 'text' | 'json';
  text?: string;
  json?: unknown;
}

export interface AgentToolResult {
  content: AgentToolResultBlock[];
  isError?: boolean;
}

/**
 * Channel-owned agent tool — registered via `ChannelPlugin.agentTools`. The
 * model invokes it by name; our `execute` handler runs locally inside the
 * OpenClaw process. Schema validation happens at the provider layer (OpenAI
 * function calling, Anthropic tool use), so every call site receives
 * schema-valid JSON. `args` is typed as `unknown` at the registration
 * boundary — matching real OpenClaw (see `types.core.ts:ChannelAgentTool`)
 * — and each tool parses it internally with its own zod schema to get
 * narrow handler types.
 */
export interface ChannelAgentTool {
  name: string;
  description: string;
  parameters: z.ZodTypeAny;
  execute: (args: unknown) => Promise<AgentToolResult> | AgentToolResult;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  ownerOnly?: boolean;
}

/**
 * Helper for authoring a typed tool — narrows `args` via the declared zod
 * schema so handler bodies get proper inference without hand-parsing every
 * time. The resulting object still fits the loose `ChannelAgentTool`
 * registration shape because we narrow internally.
 */
export function defineChannelAgentTool<TSchema extends z.ZodTypeAny>(spec: {
  name: string;
  description: string;
  parameters: TSchema;
  execute: (args: z.infer<TSchema>) => Promise<AgentToolResult> | AgentToolResult;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  ownerOnly?: boolean;
}): ChannelAgentTool {
  return {
    name: spec.name,
    description: spec.description,
    parameters: spec.parameters,
    readOnlyHint: spec.readOnlyHint,
    destructiveHint: spec.destructiveHint,
    ownerOnly: spec.ownerOnly,
    execute: async (raw) => spec.execute(spec.parameters.parse(raw) as z.infer<TSchema>),
  };
}
export type ChannelAgentToolFactory = (params: { cfg?: unknown }) => ChannelAgentTool[];

// ---------------------------------------------------------------------------
// Adapter slots (subset used by talklick)
// ---------------------------------------------------------------------------

export interface InboundEnvelope {
  channel: ChannelId;
  accountId: string;
  peer: { kind: ChatType; id: string };
  senderId: string;
  text: string;
  messageId: string;
  conversationType: ChatType;
  replyToMessageId?: string;
}

export interface OutboundDispatchContext {
  accountId: string;
  peer: { kind: ChatType; id: string };
  /** `suppressOutbound = true` means the current turn intentionally chose
   *  silence (e.g. via the `talklick_no_reply` tool). The adapter MUST NOT
   *  emit any REST call. */
  suppressOutbound?: boolean;
}

export interface ChannelConfigAdapter<TAccount> {
  listAccountIds: (cfg: unknown) => string[];
  resolveAccount: (cfg: unknown, accountId: string) => TAccount | undefined;
  defaultAccountId: (cfg: unknown) => string | undefined;
  /** OpenClaw's gateway skips `startAccount` on accounts that report
   *  `isConfigured === false`. Return `true` once we've got an api_key. */
  isConfigured?: (account: TAccount) => boolean;
  /** Lightweight summary surfaced by `openclaw channels status`. */
  describeAccount?: (account: TAccount) => {
    accountId: string;
    enabled?: boolean;
    configured?: boolean;
    linked?: boolean;
  };
}

/**
 * Matches OpenClaw's real `ChannelGatewayAdapter` shape — see
 * `openclaw/plugin-sdk/src/channels/plugins/types.adapters.d.ts`. The
 * Gateway invokes `startAccount` once per account at boot and passes a
 * context with an `abortSignal` we must observe for shutdown, and a
 * `channelRuntime` surface we use to dispatch replies into the agent
 * loop. Both methods are marked optional in the real type; we narrow
 * to required here because every account we host needs subscription
 * lifecycle.
 */
export interface ChannelGatewayContext<TAccount> {
  cfg: unknown;
  accountId: string;
  account: TAccount;
  abortSignal: AbortSignal;
  log?: {
    info?: (message: string) => void;
    warn?: (message: string) => void;
    error?: (message: string) => void;
  };
  getStatus: () => ChannelAccountSnapshot;
  setStatus: (next: ChannelAccountSnapshot) => void;
  channelRuntime?: Record<string, unknown>;
}

export interface ChannelGatewayAdapter<TAccount> {
  startAccount: (ctx: ChannelGatewayContext<TAccount>) => Promise<unknown>;
  stopAccount: (ctx: ChannelGatewayContext<TAccount>) => Promise<void>;
}

export interface ChannelOutboundAdapter<TAccount> {
  send: (params: {
    account: TAccount;
    ctx: OutboundDispatchContext;
    payload: ReplyPayload;
  }) => Promise<{ messageId: string } | { suppressed: true }>;
}

export interface ChannelMessagingAdapter {
  /** Convert an outbound target string (e.g. a conversation id) into the
   *  account + peer tuple the outbound adapter expects. */
  parseTarget: (target: string) => { accountId: string; peer: { kind: ChatType; id: string } };
}

export interface ChannelDirectoryEntry {
  kind: 'user' | 'group';
  accountId: string;
  id: string;
  label: string;
}

export interface ChannelDirectoryAdapter<TAccount> {
  listEntries: (account: TAccount) => Promise<ChannelDirectoryEntry[]>;
}

export interface ChannelAgentPromptAdapter {
  /** Short, per-turn "how to speak on this channel" hints injected into
   *  every agent prompt while this channel's session is active. */
  inboundFormattingHints?: (params: { accountId?: string | null }) => {
    text_markup: string;
    rules: string[];
  } | null;
  messageToolHints?: (params: { cfg: unknown; accountId?: string | null }) => string[];
}

/**
 * The full channel plugin shape our adapter produces. OpenClaw's real
 * `ChannelPlugin<T>` has ~30 optional slots; we only fill the ones a "simple"
 * channel needs.
 */
export interface ChannelPlugin<TAccount> {
  id: ChannelId;
  meta: ChannelMeta;
  capabilities: ChannelCapabilities;
  /** Config-prefix paths whose changes should trigger OpenClaw's hot-reload
   *  to re-call our lifecycle methods for newly-added or updated accounts. */
  reload?: { configPrefixes: string[]; noopPrefixes?: string[] };
  config: ChannelConfigAdapter<TAccount>;
  gateway: ChannelGatewayAdapter<TAccount>;
  outbound: ChannelOutboundAdapter<TAccount>;
  messaging: ChannelMessagingAdapter;
  directory?: ChannelDirectoryAdapter<TAccount>;
  agentPrompt?: ChannelAgentPromptAdapter;
  agentTools?: ChannelAgentToolFactory | ChannelAgentTool[];
  /** Status snapshot baseline + summary helpers. Without this slot
   *  OpenClaw's channel-status pipeline lacks a merge target for
   *  `setStatus` updates, which keeps `running` from surfacing. */
  status?: {
    defaultRuntime?: Record<string, unknown>;
    buildChannelSummary?: (params: {
      snapshot?: Record<string, unknown> | null;
    }) => Record<string, unknown>;
  };
  /** Channel-level config schema (zod → openclaw config schema). */
  configSchema?: unknown;
  setup?: unknown;
  setupWizard?: unknown;
}

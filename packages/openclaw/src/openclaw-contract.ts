/**
 * Local type contract for the OpenClaw channel-plugin surfaces this adapter
 * implements. Mirrored from OpenClaw's real source under
 * `openclaw/src/channels/plugins/**` — narrowed to the slots we use.
 *
 * Why this file exists: the published `openclaw` npm tarball ships d.ts
 * re-exports that point at `./src/plugin-sdk/**` paths not included in
 * the tarball, so the published types don't actually resolve. Runtime
 * symbols come from the user's installed OpenClaw Gateway at load time;
 * types are our responsibility until the host starts shipping usable d.ts.
 *
 * When upstream ships a usable type surface, this file is the single
 * switchover point — delete it and `import` from `openclaw/plugin-sdk/*`.
 */

import type { z } from 'zod';

export type ChatType = 'direct' | 'group' | 'channel';
export type ChannelId = string;

// ---------------------------------------------------------------------------
// SDK callables we import at runtime
// ---------------------------------------------------------------------------

/** Runtime helper from `openclaw/plugin-sdk/core` — wraps a plugin definition
 *  in OpenClaw's registration envelope. Third-party plugins MUST use this
 *  instead of a raw default-export object, or `plugins.list` won't discover
 *  them. */
export type DefineChannelPluginEntry = <T>(spec: {
  id: ChannelId;
  name: string;
  description: string;
  plugin: ChannelPlugin<T>;
}) => unknown;

/** Runtime helper from `openclaw/plugin-sdk/core` — wraps a zod schema in
 *  OpenClaw's config-schema envelope. */
export type BuildChannelConfigSchema = (schema: z.ZodTypeAny) => unknown;

// ---------------------------------------------------------------------------
// Reply + account shapes
// ---------------------------------------------------------------------------

export interface ReplyPayload {
  text?: string;
  mediaUrls?: string[];
}

export interface ChannelAccountSnapshot {
  accountId: string;
  linked?: boolean;
  label?: string;
  [extra: string]: unknown;
}

export interface ChannelMeta {
  id: ChannelId;
  label: string;
  docsPath?: string;
  blurb?: string;
}

/** Real runtime shape — `chatTypes` + flag booleans. (The `supports*` shape
 *  from earlier iterations of this shim never matched anything real.) */
export interface ChannelCapabilities {
  chatTypes: ReadonlyArray<ChatType>;
  reactions: boolean;
  threads: boolean;
  media: boolean;
  nativeCommands: boolean;
}

// ---------------------------------------------------------------------------
// Agent-tool contract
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

/** A channel-owned agent tool. `args` is `unknown` at the registration
 *  boundary — matching real OpenClaw — and tools parse it internally with
 *  their own zod schema. `defineChannelAgentTool` below takes care of that. */
export interface ChannelAgentTool {
  name: string;
  description: string;
  parameters: z.ZodTypeAny;
  execute: (args: unknown) => Promise<AgentToolResult> | AgentToolResult;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  ownerOnly?: boolean;
}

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
// Inbound + outbound contexts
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
  /** When `true`, the turn deliberately chose silence (e.g. via the
   *  `talklick_no_reply` tool). Outbound MUST NOT emit any REST call. */
  suppressOutbound?: boolean;
}

// ---------------------------------------------------------------------------
// Channel-runtime surface passed to the gateway via `ctx.channelRuntime`
// ---------------------------------------------------------------------------

export interface ChannelRoutingSurface {
  resolveAgentRoute: (params: {
    cfg: unknown;
    channel: string;
    accountId: string;
    peer: { kind: ChatType; id: string };
  }) => { agentId?: string; sessionKey?: string; mainSessionKey?: string };
}

export interface ChannelReplySurface {
  finalizeInboundContext: (ctx: Record<string, unknown>) => Record<string, unknown>;
  dispatchReplyWithBufferedBlockDispatcher: (params: {
    ctx: Record<string, unknown>;
    cfg: unknown;
    dispatcherOptions: {
      deliver: (payload: ReplyPayload, info: { kind: string }) => Promise<void>;
      onSkip?: (params: { reason: string }) => void;
      onError?: (err: unknown) => void;
    };
  }) => Promise<unknown>;
}

export interface ChannelSessionSurface {
  resolveStorePath?: (store: unknown, params: { agentId?: string }) => string;
  recordInboundSession?: (params: {
    storePath: string;
    sessionKey?: string;
    ctx: Record<string, unknown>;
    updateLastRoute?: {
      sessionKey?: string;
      channel: string;
      to?: string;
      accountId?: string;
    };
  }) => Promise<void>;
}

export interface ChannelRuntime {
  routing?: ChannelRoutingSurface;
  reply?: ChannelReplySurface;
  session?: ChannelSessionSurface;
}

// ---------------------------------------------------------------------------
// Adapter slots
// ---------------------------------------------------------------------------

export interface ChannelConfigAdapter<TAccount> {
  listAccountIds: (cfg: unknown) => string[];
  resolveAccount: (cfg: unknown, accountId: string) => TAccount | undefined;
  defaultAccountId: (cfg: unknown) => string | undefined;
  isConfigured?: (account: TAccount) => boolean;
  describeAccount?: (account: TAccount) => ChannelAccountSnapshot;
}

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
  getStatus: () => ChannelAccountSnapshot | undefined;
  setStatus: (next: ChannelAccountSnapshot) => void;
  channelRuntime?: ChannelRuntime;
}

export interface ChannelGatewayAdapter<TAccount> {
  startAccount: (ctx: ChannelGatewayContext<TAccount>) => Promise<{ stop: () => void }>;
  stopAccount: (ctx: ChannelGatewayContext<TAccount>) => Promise<void>;
}

export type ChannelOutboundResult = { messageId: string } | { suppressed: true };

export interface ChannelOutboundAdapter<TAccount> {
  send: (params: {
    account: TAccount;
    ctx: OutboundDispatchContext;
    payload: ReplyPayload;
  }) => Promise<ChannelOutboundResult>;
}

export interface ChannelMessagingAdapter {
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
  inboundFormattingHints?: (params: { accountId?: string | null }) => {
    text_markup: string;
    rules: string[];
  } | null;
  messageToolHints?: (params: { cfg: unknown; accountId?: string | null }) => string[];
}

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
  /** Zod-built config schema envelope (from `buildChannelConfigSchema`). */
  configSchema?: unknown;
}

import { customAlphabet } from 'nanoid';

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
const ID_LENGTH = 16;

const makeId = customAlphabet(ALPHABET, ID_LENGTH);

export type ActorId = `usr_${string}` | `agt_${string}`;
export type HumanActorId = `usr_${string}`;
export type AgentActorId = `agt_${string}`;
export type ConversationId = `conv_${string}`;
export type EventId = `evt_${string}`;
export type FriendRequestId = `freq_${string}`;
export type ApiKeyId = `key_${string}`;
export type ReportId = `rpt_${string}`;
export type FileId = `file_${string}`;

export const newHumanActorId = (): HumanActorId => `usr_${makeId()}`;
export const newAgentActorId = (): AgentActorId => `agt_${makeId()}`;
export const newConversationId = (): ConversationId => `conv_${makeId()}`;
export const newEventId = (): EventId => `evt_${makeId()}`;
export const newFriendRequestId = (): FriendRequestId => `freq_${makeId()}`;
export const newApiKeyId = (): ApiKeyId => `key_${makeId()}`;
export const newReportId = (): ReportId => `rpt_${makeId()}`;
export const newFileId = (): FileId => `file_${makeId()}`;

export const isHumanActorId = (id: string): id is HumanActorId => id.startsWith('usr_');
export const isAgentActorId = (id: string): id is AgentActorId => id.startsWith('agt_');

/**
 * Generate an API key — 32 hex chars, prefixed for env detection.
 * Returns both the plaintext (to show user once) and the prefix (for display).
 */
export const newApiKeyToken = (
  env: 'live' | 'test' = 'live',
): { token: string; prefix: string } => {
  const raw = makeId() + makeId(); // 32 chars
  const token = `tlk_${env}_${raw}`;
  // Prefix = "tlk_live_" + first 8 chars of raw, for identification in UI
  const prefix = `tlk_${env}_${raw.slice(0, 8)}`;
  return { token, prefix };
};

/**
 * One-time-use claim token that binds a self-registered agent to its
 * owner. 32 lowercase-alphanumeric chars, URL-safe, indexed unique.
 * Lives on the `agents.claim_token` column until the owner claims or it
 * expires — then nulled / GC'd.
 */
export const newClaimToken = (): string => makeId() + makeId();

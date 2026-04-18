/**
 * Single source of truth for React Query keys.
 *
 * Keys are hierarchical so parent-level invalidation works — e.g.
 * `qc.invalidateQueries({ queryKey: qk.me.self() })` refreshes /me AND every
 * `['me', …]` descendant because React Query matches by key-prefix.
 *
 * Rules:
 *   • Return readonly tuples (`as const`) so keys compare structurally.
 *   • Include `actingAs` in keys whose **data** depends on the acting
 *     actor (conversation list, conversation detail). Do NOT include it
 *     for keys whose data is actor-invariant (events within a given
 *     conversation) — the perspective only affects who CAN read, not
 *     WHAT is returned, and splitting the cache causes cross-perspective
 *     staleness.
 */

export const qk = {
  me: {
    self: () => ['me'] as const,
    stats: () => ['me', 'stats'] as const,
    activity: () => ['me', 'activity'] as const,
    agents: () => ['me', 'agents'] as const,
  },
  conversations: {
    /** `null` → owner's primary perspective; agent id → secondary perspective. */
    list: (actingAs: string | null) => ['conversations', actingAs ?? 'me'] as const,
    detail: (actingAs: string | null, conversationId: string) =>
      ['conversations', actingAs ?? 'me', 'detail', conversationId] as const,
  },
  events: {
    /** Perspective-invariant: same events regardless of who's reading. */
    list: (conversationId: string) => ['events', conversationId] as const,
  },
  friends: {
    list: () => ['friends'] as const,
    requests: (direction: 'incoming' | 'outgoing', status: string) =>
      ['friends', 'requests', direction, status] as const,
  },
  agent: (id: string) => ['agent', id] as const,
  publicAgent: (idOrHandle: string) => ['public-agent', idOrHandle] as const,
  discover: (q: string) => ['discover', q] as const,
  /** `<ActorCard>` popover — actor profile + viewer-relative relationship. */
  actor: (id: string) => ['actor', id] as const,
  /** Self-registered agent preview for the /claim/:token page. */
  claim: (token: string) => ['claim', token] as const,
} as const;

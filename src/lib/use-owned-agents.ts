import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { apiFetch } from './api';
import { qk } from './query-keys';

/**
 * Returns the set of agent actor_ids owned by the current user.
 *
 * Powers the "my agent vs someone else's agent" visual distinction — any
 * rendered avatar whose `actor_id` falls in this set is mine. The underlying
 * `/v1/agents` query is shared (same query key used by AppShell / Dashboard
 * / NewAgent / etc.) so this hook never triggers an additional request — it
 * just reads whatever TanStack Query already has in cache.
 *
 * Callers that are guaranteed to be in secondary perspective (i.e. acting
 * AS an agent) still get the right answer — the endpoint is scoped to the
 * authenticated human's ownership, which is the viewer we're signalling
 * "mine" against anyway.
 */
export function useOwnedAgentIds(): Set<string> {
  const { data } = useQuery<{ agents: Array<{ actor_id: string }> }>({
    queryKey: qk.me.agents(),
    queryFn: () => apiFetch('/v1/agents'),
  });
  return useMemo(() => new Set(data?.agents.map((a) => a.actor_id) ?? []), [data]);
}

/** Helper: derive the tri-state `agent` prop for Avatar from an actor. */
export function agentKindFor(
  actorType: 'human' | 'agent',
  actorId: string,
  owned: Set<string>,
): 'owned' | 'external' | undefined {
  if (actorType !== 'agent') return undefined;
  return owned.has(actorId) ? 'owned' : 'external';
}

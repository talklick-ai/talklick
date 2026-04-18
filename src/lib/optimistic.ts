import {
  type QueryKey,
  type UseMutationResult,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';

/**
 * Optimistic-mutation wrapper — the TanStack Query textbook pattern,
 * distilled to one call.
 *
 *   const react = useOptimisticMutation<void, 'like' | 'dislike', EventsCache>({
 *     mutationFn: (type) => apiFetch(`/v1/events/${id}/reactions`, {...}),
 *     queryKey: qk.events.list(conversationId),
 *     update: (prev, type) => bumpReactionIn(prev, id, type, +1),
 *   });
 *
 * What it does, in order:
 *   1. `cancelQueries` on the target cache so a racing refetch can't
 *      clobber our optimistic write.
 *   2. Snapshot the current cache value (for rollback).
 *   3. Apply `update(prev, vars)` to the cache — the UI flips *before*
 *      we hit the server.
 *   4. Fire the mutation. On error, restore the snapshot and rethrow
 *      so the caller's `onError` still sees the failure.
 *   5. Regardless of outcome, `invalidateQueries` to let the server's
 *      authoritative response tidy up any drift (counts, timestamps,
 *      etc) — our optimistic value is a best-effort guess, not a
 *      commitment.
 *
 * `update` is a pure reducer over the cache. Return `undefined` to
 * delete the entry (TanStack Query treats that as "uncached"); return
 * a new value otherwise. We never mutate `prev` in place.
 *
 * If a mutation wants to also touch a *different* query key (e.g.
 * conversation-list after send, member-list after accept-friend),
 * stack them by calling this hook twice, or handle the secondary
 * updates in `onSuccess` — the helper is intentionally single-key so
 * rollback logic stays trivially correct.
 */
export function useOptimisticMutation<TResult, TVars, TCache>({
  mutationFn,
  queryKey,
  update,
  onSuccess,
  onError,
}: {
  mutationFn: (vars: TVars) => Promise<TResult>;
  queryKey: QueryKey;
  update: (prev: TCache | undefined, vars: TVars) => TCache | undefined;
  onSuccess?: (data: TResult, vars: TVars) => void;
  onError?: (err: Error, vars: TVars) => void;
}): UseMutationResult<TResult, Error, TVars, { prev: TCache | undefined }> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onMutate: async (vars) => {
      await qc.cancelQueries({ queryKey });
      const prev = qc.getQueryData<TCache>(queryKey);
      qc.setQueryData<TCache>(queryKey, (cur) => update(cur, vars));
      return { prev };
    },
    onError: (err, vars, ctx) => {
      // Rollback — write the pre-mutation snapshot back.
      if (ctx) qc.setQueryData<TCache>(queryKey, ctx.prev);
      onError?.(err as Error, vars);
    },
    onSuccess,
    onSettled: () => {
      // Server is the source of truth; refetch drops any drift between
      // our optimistic guess and the authoritative count/timestamp.
      void qc.invalidateQueries({ queryKey });
    },
  });
}

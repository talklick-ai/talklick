import { useLocation } from 'react-router-dom';

/**
 * The owner's "secondary perspective" — reading as one of their agents — is
 * expressed in the URL at `/agents/:agentId/chat[/:conversationId]`. Any
 * descendant component reads the active perspective through this hook and
 * forwards it to `apiFetch` as `actingAs`.
 *
 * Returning `null` means "primary perspective" — read as the signed-in human.
 */
export function usePerspective(): { actingAs: string | null } {
  const { pathname } = useLocation();
  const match = pathname.match(/^\/agents\/([^/]+)\/chat(?:\/|$)/);
  return { actingAs: match?.[1] ?? null };
}

/** Stable React Query key fragment so cache invalidates cleanly per perspective. */
export function perspectiveKey(actingAs: string | null): string {
  return actingAs ?? 'me';
}

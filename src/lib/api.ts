import { toast } from 'sonner';

/**
 * The SPA and Worker ship as one bundle on one origin — `/api/*` and `/v1/*`
 * resolve to the same Worker that serves the HTML. No CORS, no absolute URL.
 */
const API_BASE = '';

export interface ApiErrorBody {
  error: { code: string; message: string; details?: Record<string, unknown> };
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Once-only redirect guard. A 401 on a protected `/v1/*` path means our
 * session cookie outlived its server-side row (signed out on another tab,
 * the dev DB was reset, a TTL expired). `apiFetch` handles the recovery
 * centrally: POST Better Auth's sign-out with proper headers (the server
 * sets Max-Age=0 on every session cookie it owns), then hard-navigate to
 * `/auth/sign-in?expired=1`. The guard stops the three concurrent 401s on
 * `/me` + `/agents` + `/conversations` from each triggering a redirect.
 *
 * Note: don't narrow this to bypass with `already on /auth/*` — the only
 * caller of `apiFetch` we gate on path above is Better Auth itself.
 */
let redirectingToSignIn = false;
async function recoverFromStaleSession(): Promise<void> {
  if (redirectingToSignIn) return;
  redirectingToSignIn = true;
  try {
    // Content-Type + empty-object body is what Better Auth's route parser
    // expects; a bare `POST` with no content-type sometimes 400s silently,
    // leaving the cookie alive and trapping the SPA in a redirect loop.
    await fetch('/api/auth/sign-out', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
  } catch {
    /* best-effort — we're leaving this page anyway */
  }
  window.location.assign('/auth/sign-in?expired=1');
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { showErrorToast?: boolean; actingAs?: string | null } = {},
): Promise<T> {
  const { actingAs, showErrorToast, ...rest } = options;
  const url =
    actingAs && (!rest.method || rest.method === 'GET')
      ? `${API_BASE}${path}${path.includes('?') ? '&' : '?'}acting_as=${encodeURIComponent(actingAs)}`
      : `${API_BASE}${path}`;
  const res = await fetch(url, {
    credentials: 'include',
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...rest.headers,
    },
  });

  if (!res.ok) {
    // `/api/auth/*` is Better Auth's own surface — on a 401 there it means
    // "wrong password", not "your session died". Skip auto-recovery.
    if (res.status === 401 && !path.startsWith('/api/auth/')) {
      void recoverFromStaleSession();
    }
    let errorBody: ApiErrorBody | null = null;
    try {
      errorBody = await res.json();
    } catch {
      /* ignore */
    }
    const err = new ApiError(
      res.status,
      errorBody?.error.code ?? 'INTERNAL_ERROR',
      errorBody?.error.message ?? res.statusText,
      errorBody?.error.details,
    );
    if (showErrorToast !== false && res.status !== 401) {
      toast.error(err.message);
    }
    throw err;
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

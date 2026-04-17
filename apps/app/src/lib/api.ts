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
    if (showErrorToast !== false) {
      toast.error(err.message);
    }
    throw err;
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

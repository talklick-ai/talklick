import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Per-request correlation fields, propagated via AsyncLocalStorage.
 *
 *   - `request_id` is assigned by the request-log middleware on entry.
 *   - `actor_id` is filled in by `authMiddleware` after credentials resolve.
 *   - `method` and `path` are set once at request start.
 *
 * The logger pulls from here via `setLogContextReader`, so every
 * `log.info/warn/error` call inside a request gets these fields for free
 * without threading a logger argument through every function.
 *
 * `nodejs_compat` (enabled in wrangler.toml) is what makes
 * AsyncLocalStorage work inside the Worker runtime.
 */
export interface RequestContext {
  request_id: string;
  method: string;
  path: string;
  actor_id?: string;
  is_agent?: boolean;
}

const store = new AsyncLocalStorage<RequestContext>();

export function runInRequestContext<T>(ctx: RequestContext, fn: () => Promise<T>): Promise<T> {
  return store.run(ctx, fn);
}

export function getRequestContext(): RequestContext | undefined {
  return store.getStore();
}

/** Patch the current request's context (e.g. after auth resolves actor_id). */
export function updateRequestContext(patch: Partial<RequestContext>): void {
  const ctx = store.getStore();
  if (ctx) Object.assign(ctx, patch);
}

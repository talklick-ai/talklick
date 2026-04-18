import { log } from '@shared';
import type { MiddlewareHandler } from 'hono';
import type { HonoEnv } from '../env';
import { runInRequestContext } from '../lib/request-context';

/**
 * Opens the per-request AsyncLocalStorage context, assigns a request_id,
 * and emits one structured access log on exit.
 *
 * Replaces Hono's built-in `logger()` — that one writes unstructured text,
 * which doesn't correlate with the rest of our JSON logs. With this
 * middleware a whole request (access log + business events + errors) is
 * one `request_id` filter in Workers Logs.
 */
export const requestLog: MiddlewareHandler<HonoEnv> = async (c, next) => {
  const requestId = c.req.header('X-Request-Id') ?? crypto.randomUUID();
  const url = new URL(c.req.url);
  const started = Date.now();

  await runInRequestContext(
    {
      request_id: requestId,
      method: c.req.method,
      path: url.pathname,
    },
    async () => {
      let caught: unknown;
      try {
        await next();
      } catch (err) {
        caught = err;
        throw err;
      } finally {
        const durationMs = Date.now() - started;
        const status = c.res?.status ?? (caught ? 500 : 0);
        // Access log is always emitted, even on error — the error path
        // also logs its own `unhandled_error` entry so you get both views.
        // JSON field stays snake_case; the local variable follows TS rules.
        log.info('http_request', { status, duration_ms: durationMs });
      }
    },
  );

  // Surface the id so clients (and curl) can reference it in support tickets.
  c.res.headers.set('X-Request-Id', requestId);
};

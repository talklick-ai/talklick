import { ApiError, log } from '@shared';
import type { ErrorHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { HonoEnv } from '../env';

/**
 * Global error handler. ApiError + HTTPException render cleanly and don't
 * need logging (they're expected control flow). Everything else is an
 * unhandled_error — logged with stack, and surfaced to the client only
 * in dev so we don't leak internals in production.
 */
export const onErrorHandler: ErrorHandler<HonoEnv> = (err, c) => {
  if (err instanceof ApiError) {
    return c.json(err.toJSON(), err.status as 400 | 401 | 402 | 403 | 404 | 409 | 429 | 500);
  }
  if (err instanceof HTTPException) {
    return c.json({ error: { code: 'INTERNAL_ERROR', message: err.message } }, err.status);
  }

  const e = err as Error;
  log.error('unhandled_error', { name: e.name, message: e.message, stack: e.stack });

  const isDev = c.env.ENVIRONMENT !== 'production';
  return c.json(
    {
      error: {
        code: 'INTERNAL_ERROR',
        message: isDev ? `${e.name}: ${e.message}` : 'Internal server error',
        ...(isDev && e.stack ? { stack: e.stack } : {}),
      },
    },
    500,
  );
};

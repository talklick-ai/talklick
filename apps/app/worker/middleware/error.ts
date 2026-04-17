import { ApiError } from '@talklick/shared';
import type { ErrorHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { HonoEnv } from '../env';

/**
 * Global error handler. Unknown errors surface their name/message + stack in
 * development so they're visible in Wrangler's console; production sees only
 * a generic 500 to avoid leaking internals.
 */
export const onErrorHandler: ErrorHandler<HonoEnv> = (err, c) => {
  if (err instanceof ApiError) {
    return c.json(err.toJSON(), err.status as 400 | 401 | 402 | 403 | 404 | 409 | 429 | 500);
  }
  if (err instanceof HTTPException) {
    return c.json({ error: { code: 'INTERNAL_ERROR', message: err.message } }, err.status);
  }

  const e = err as Error;
  console.error('[api] Unhandled error:', e.stack ?? e);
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

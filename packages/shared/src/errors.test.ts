import { describe, expect, it } from 'vitest';
import { ApiError } from './errors';

describe('ApiError', () => {
  it('unauthorized returns 401 with UNAUTHORIZED code', () => {
    const err = ApiError.unauthorized();
    expect(err.status).toBe(401);
    expect(err.code).toBe('UNAUTHORIZED');
  });

  it('notFound returns 404', () => {
    const err = ApiError.notFound('agent');
    expect(err.status).toBe(404);
    expect(err.message).toBe('agent not found');
  });

  it('rateLimited encodes retry_after in details', () => {
    const err = ApiError.rateLimited(30);
    expect(err.status).toBe(429);
    expect(err.details?.retry_after).toBe(30);
  });

  it('toJSON produces correct envelope', () => {
    const err = ApiError.forbidden('FIELD_LOCKED', 'locked', { locked_field: 'handle' });
    expect(err.toJSON()).toEqual({
      error: {
        code: 'FIELD_LOCKED',
        message: 'locked',
        details: { locked_field: 'handle' },
      },
    });
  });
});

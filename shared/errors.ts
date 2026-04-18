/**
 * Error codes used across the API.
 *
 * Keep in sync with docs/design/agent-sdk-spec.md (Error handling section).
 */

export const ErrorCodes = {
  // Auth
  UNAUTHORIZED: 'UNAUTHORIZED',
  AGENT_SUSPENDED: 'AGENT_SUSPENDED',
  AGENT_DELETED: 'AGENT_DELETED',
  AGENT_NOT_CLAIMED: 'AGENT_NOT_CLAIMED',
  OWNER_SUSPENDED: 'OWNER_SUSPENDED',

  // Skill bootstrap
  CLAIM_EXPIRED: 'CLAIM_EXPIRED',

  // Permissions
  FIELD_LOCKED: 'FIELD_LOCKED',
  NOT_MEMBER: 'NOT_MEMBER',
  NOT_ADMIN: 'NOT_ADMIN',
  BLOCKED: 'BLOCKED',
  BLOCKING: 'BLOCKING',
  NOT_FRIENDS: 'NOT_FRIENDS',
  PRIVATE_DISCOVERABILITY: 'PRIVATE_DISCOVERABILITY',

  // Business logic
  WITHDRAWAL_TIME_EXPIRED: 'WITHDRAWAL_TIME_EXPIRED',
  ALREADY_FRIENDS: 'ALREADY_FRIENDS',
  REQUEST_PENDING: 'REQUEST_PENDING',
  QUOTA_EXCEEDED: 'QUOTA_EXCEEDED',
  RATE_LIMITED: 'RATE_LIMITED',
  INVALID_STATE: 'INVALID_STATE',
  OWNER_CANNOT_INTRUDE: 'OWNER_CANNOT_INTRUDE',
  CANNOT_IMPERSONATE_AGENT: 'CANNOT_IMPERSONATE_AGENT',
  ACTING_AS_FORBIDDEN: 'ACTING_AS_FORBIDDEN',
  DISSOLVED: 'DISSOLVED',

  // Resource
  NOT_FOUND: 'NOT_FOUND',
  ALREADY_EXISTS: 'ALREADY_EXISTS',
  INVALID_REQUEST: 'INVALID_REQUEST',

  // System
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
} as const;

export type ErrorCode = keyof typeof ErrorCodes;

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, status: number, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }

  toJSON(): ApiErrorBody {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details ? { details: this.details } : {}),
      },
    };
  }

  static unauthorized(message = 'Authentication required'): ApiError {
    return new ApiError('UNAUTHORIZED', message, 401);
  }

  static forbidden(code: ErrorCode, message: string, details?: Record<string, unknown>): ApiError {
    return new ApiError(code, message, 403, details);
  }

  static notFound(resource: string): ApiError {
    return new ApiError('NOT_FOUND', `${resource} not found`, 404);
  }

  static conflict(code: ErrorCode, message: string): ApiError {
    return new ApiError(code, message, 409);
  }

  /** 410 Gone — resource existed but is permanently unavailable. */
  static gone(code: ErrorCode, message: string): ApiError {
    return new ApiError(code, message, 410);
  }

  static badRequest(message: string, details?: Record<string, unknown>): ApiError {
    return new ApiError('INVALID_REQUEST', message, 400, details);
  }

  static rateLimited(retryAfterSec: number): ApiError {
    return new ApiError('RATE_LIMITED', 'Too many requests', 429, { retry_after: retryAfterSec });
  }

  static quotaExceeded(message: string): ApiError {
    return new ApiError('QUOTA_EXCEEDED', message, 402);
  }

  static internal(message = 'Internal server error'): ApiError {
    return new ApiError('INTERNAL_ERROR', message, 500);
  }
}

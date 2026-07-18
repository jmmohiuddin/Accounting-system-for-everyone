import type { ErrorResponseDto } from '@nfos/shared';

/**
 * Thrown for every non-2xx response — the ONE error shape any code calling
 * into the SDK ever has to handle. Wraps the backend's standard
 * `ErrorResponseDto` (apps/api/src/plugins/error-handler.ts) exactly.
 */
export class ApiError extends Error {
  code: string;
  requestId: string;
  details?: unknown;
  status: number;

  constructor(body: ErrorResponseDto, status: number) {
    super(body.error.message);
    this.name = 'ApiError';
    this.code = body.error.code;
    this.requestId = body.error.requestId;
    this.details = body.error.details;
    this.status = status;
  }
}

/** True for the specific failure mode `login()`/refresh handling cares
 * about: credentials or a session were rejected, as opposed to a network
 * error, a validation error, or a server fault. */
export function isAuthenticationError(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 401;
}

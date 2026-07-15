/**
 * Base class for every intentional, expected error the API raises.
 * Anything NOT an AppError that reaches the global handler is treated as an
 * unexpected bug and logged at a higher severity (see plugins/error-handler.ts).
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(params: { message: string; statusCode: number; code: string; details?: unknown }) {
    super(params.message);
    this.name = this.constructor.name;
    this.statusCode = params.statusCode;
    this.code = params.code;
    this.details = params.details;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super({ message, statusCode: 400, code: 'VALIDATION_ERROR', details });
  }
}

export class AuthenticationError extends AppError {
  constructor(message = 'Authentication required') {
    super({ message, statusCode: 401, code: 'AUTHENTICATION_ERROR' });
  }
}

export class AuthorizationError extends AppError {
  constructor(message = 'Not permitted') {
    super({ message, statusCode: 403, code: 'AUTHORIZATION_ERROR' });
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super({ message, statusCode: 404, code: 'NOT_FOUND' });
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: unknown) {
    super({ message, statusCode: 409, code: 'CONFLICT', details });
  }
}

/**
 * Reserved specifically for violations of the locked architecture's integrity
 * rules (Equity Change Rule, Two-Check Rule, etc.) — Phase 1 business logic
 * will throw this; it exists now so the error contract is stable before that
 * code is written.
 */
export class IntegrityRuleViolationError extends AppError {
  constructor(message: string, details?: unknown) {
    super({ message, statusCode: 422, code: 'INTEGRITY_RULE_VIOLATION', details });
  }
}

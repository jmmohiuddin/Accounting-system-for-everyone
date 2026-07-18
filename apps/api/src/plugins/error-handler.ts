import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { ZodError } from 'zod';
import { AppError } from '../errors/AppError.js';
import type { ErrorResponseDto } from '../api-contracts/common.js';

/**
 * Single, consistent JSON error contract for every response the API ever
 * sends — web and future Android clients can rely on this shape without
 * guessing per-endpoint. Every error is logged with the request id that also
 * appears in the response, so a founder-reported problem can always be traced
 * back to the exact log line (ties to Architecture AT-05's "trace" principle).
 */
export default fp(async function errorHandlerPlugin(app: FastifyInstance) {
  app.setErrorHandler(
    (error: FastifyError | AppError, request: FastifyRequest, reply: FastifyReply) => {
      const requestId = request.id;

      if (error instanceof AppError) {
        request.log.warn({ err: error, requestId }, 'handled application error');
        const body: ErrorResponseDto = {
          error: {
            code: error.code,
            message: error.message,
            details: error.details,
            requestId,
          },
        };
        return reply.status(error.statusCode).send(body);
      }

      // Zod validation failures — raised either by the route validator
      // (fastify-type-provider-zod) or by a service's own schema.parse()
      // (Transaction Engine parses its input DTOs internally). Same
      // consistent 400 contract either way; only the issue list is
      // exposed, never zod internals.
      if (error instanceof ZodError) {
        request.log.warn({ err: error, requestId }, 'request validation failed');
        const body: ErrorResponseDto = {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Request validation failed',
            details: error.issues.map((issue) => ({
              path: issue.path.join('.'),
              code: issue.code,
              message: issue.message,
            })),
            requestId,
          },
        };
        return reply.status(400).send(body);
      }

      // Fastify's own validation errors (schema-based request validation)
      if (error.validation) {
        request.log.warn({ err: error, requestId }, 'request validation failed');
        const body: ErrorResponseDto = {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Request validation failed',
            details: error.validation,
            requestId,
          },
        };
        return reply.status(400).send(body);
      }

      // Framework-raised client errors that are NOT AppErrors — rate
      // limiting (429), body over bodyLimit (413), bad content type (415),
      // malformed JSON (400), etc. Honor their status and keep the standard
      // contract; only genuinely unknown errors fall through to 500 below.
      if (
        typeof error.statusCode === 'number' &&
        error.statusCode >= 400 &&
        error.statusCode < 500
      ) {
        request.log.warn({ err: error, requestId }, 'client request error');
        const code =
          error.statusCode === 429
            ? 'RATE_LIMITED'
            : error.statusCode === 413
              ? 'PAYLOAD_TOO_LARGE'
              : (error.code ?? 'BAD_REQUEST');
        const body: ErrorResponseDto = {
          error: { code, message: error.message, requestId },
        };
        return reply.status(error.statusCode).send(body);
      }

      // Anything else is unexpected — log loudly, never leak internals to the client.
      request.log.error({ err: error, requestId }, 'unhandled error');
      const body: ErrorResponseDto = {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Something went wrong. Please try again.',
          requestId,
        },
      };
      return reply.status(500).send(body);
    },
  );

  app.setNotFoundHandler((request: FastifyRequest, reply: FastifyReply) => {
    const body: ErrorResponseDto = {
      error: {
        code: 'NOT_FOUND',
        message: `Route ${request.method} ${request.url} not found`,
        requestId: request.id,
      },
    };
    return reply.status(404).send(body);
  });
});

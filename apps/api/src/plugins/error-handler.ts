import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { AppError } from '../errors/AppError.js';

interface ErrorResponseBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId: string;
  };
}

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
        const body: ErrorResponseBody = {
          error: {
            code: error.code,
            message: error.message,
            details: error.details,
            requestId,
          },
        };
        return reply.status(error.statusCode).send(body);
      }

      // Fastify's own validation errors (schema-based request validation)
      if (error.validation) {
        request.log.warn({ err: error, requestId }, 'request validation failed');
        const body: ErrorResponseBody = {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Request validation failed',
            details: error.validation,
            requestId,
          },
        };
        return reply.status(400).send(body);
      }

      // Anything else is unexpected — log loudly, never leak internals to the client.
      request.log.error({ err: error, requestId }, 'unhandled error');
      const body: ErrorResponseBody = {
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
    const body: ErrorResponseBody = {
      error: {
        code: 'NOT_FOUND',
        message: `Route ${request.method} ${request.url} not found`,
        requestId: request.id,
      },
    };
    return reply.status(404).send(body);
  });
});

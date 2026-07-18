import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import { enterRequestContext } from '../lib/request-context.js';

/**
 * Request/correlation identity for every request:
 *
 *  - Request id: always server-generated (config/logger.ts genReqId), never
 *    client-influenced — it uniquely names THIS request in THIS process and
 *    appears in every log line and error body.
 *  - Correlation id: names the end-to-end operation a request belongs to.
 *    A client (web app, future Android app, a retry wrapper) may supply
 *    `x-correlation-id` to tie several API calls together; if absent, it
 *    defaults to the request id. Client-supplied values are sanitized
 *    (charset + length) before being trusted into logs — never interpolated
 *    raw (log-injection guard).
 *
 * Both are echoed as response headers on every response, success or error,
 * so a founder-reported problem can always be traced to exact log lines.
 */

const CORRELATION_ID_SAFE = /^[A-Za-z0-9_.:-]{1,128}$/;

export default fp(async function requestContextPlugin(app: FastifyInstance) {
  app.decorateRequest('correlationId', '');

  app.addHook('onRequest', async (request, reply) => {
    const supplied = request.headers['x-correlation-id'];
    const candidate = Array.isArray(supplied) ? supplied[0] : supplied;
    request.correlationId =
      candidate && CORRELATION_ID_SAFE.test(candidate) ? candidate : request.id;

    reply.header('x-request-id', request.id);
    reply.header('x-correlation-id', request.correlationId);

    // Bind the ids to this request's async chain so domain events published
    // anywhere beneath it (services, post-commit hooks) can stamp them —
    // without any layer below the API knowing HTTP exists.
    enterRequestContext({ requestId: request.id, correlationId: request.correlationId });
  });
});

declare module 'fastify' {
  interface FastifyRequest {
    correlationId: string;
  }
}

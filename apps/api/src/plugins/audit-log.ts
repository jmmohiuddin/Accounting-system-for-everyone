import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';

/**
 * Structured audit line for every state-changing request (Architecture
 * BR-03: "who did it" is a first-class requirement; AT-07: server-assigned
 * timestamps only). One line per mutating request, emitted at response
 * time so the outcome (status code) is part of the record.
 *
 * This is the HTTP-layer audit trail — the ledger itself remains the
 * financial audit trail (immutable journal, Trigger 5). This log answers
 * "which founder called which endpoint, when, from where, and what
 * happened", including rejected attempts (4xx/5xx), which the journal by
 * definition never records.
 *
 * Sensitive fields never appear here: the logger's global redaction
 * (config/logger.ts) covers headers/tokens, and this hook deliberately
 * logs no request body at all — bodies can contain amounts/reasons, which
 * are fine, but also passwords on auth routes; omitting bodies wholesale
 * is simpler and safer than per-route allowlists.
 */

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export default fp(async function auditLogPlugin(app: FastifyInstance) {
  app.addHook('onResponse', async (request, reply) => {
    if (!MUTATING_METHODS.has(request.method)) {
      return;
    }

    request.log.info(
      {
        audit: true,
        founderId: request.user?.founderId ?? null,
        method: request.method,
        route: request.routeOptions.url ?? request.url,
        statusCode: reply.statusCode,
        durationMs: Number(reply.elapsedTime.toFixed(1)),
        requestId: request.id,
        correlationId: request.correlationId,
        ip: request.ip,
      },
      'audit',
    );
  });
});

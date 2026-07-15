import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { AuthenticationError } from '../errors/AppError.js';

/**
 * Decorates the Fastify instance with an `authenticate` preHandler that any
 * route can opt into via `{ preHandler: [app.authenticate] }`. Verifies the
 * JWT access token and populates `request.user`.
 *
 * This is deliberately the ONLY code path in the entire application allowed
 * to establish "who is making this request" — every mutating route that
 * needs to know which founder acted (for BR-03's "who did it" requirement,
 * and for routing dual-approval confirmations, BR-07) goes through here.
 *
 * No founder-account business logic lives in this file — it only verifies
 * a token that Phase 1's real login flow will issue.
 */
export default fp(async function authPlugin(app: FastifyInstance) {
  app.decorate(
    'authenticate',
    async function authenticate(request: FastifyRequest, _reply: FastifyReply) {
      try {
        await request.jwtVerify();
      } catch {
        throw new AuthenticationError('Invalid or expired access token');
      }
    },
  );
});

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

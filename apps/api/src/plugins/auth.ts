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
 * `mfaVerified` gate (Architecture SEC-02): a token is only ever signed
 * with `mfaVerified: false` for a founder whose MFA is enabled but not yet
 * confirmed this session (the short-lived provisional token returned by
 * `POST /auth/login`, meant only for `POST /auth/mfa/login-verify`).
 * Accepting it here would let a bare password bypass the second factor —
 * `authenticate` refuses it exactly like an expired token, not a
 * lower-privilege session.
 *
 * No founder-account business logic lives in this file — it only verifies
 * a token that the real login flow issues.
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
      if (!request.user.mfaVerified) {
        throw new AuthenticationError('MFA verification required');
      }
    },
  );
});

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

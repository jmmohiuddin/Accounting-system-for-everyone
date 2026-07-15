import fastifyJwt from '@fastify/jwt';
import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import { env } from '../config/env.js';

/**
 * Access-token JWT verification, registered globally.
 * Refresh-token signing/verification uses a *different* secret and is
 * handled separately wherever the real login/refresh routes are built
 * (Phase 1) — this plugin only configures the access-token side that
 * `authenticate` (see plugins/auth.ts) depends on.
 *
 * Token-based (not cookie-only) auth is a deliberate choice per the
 * Development Specification §2.1 — it lets the future Android client
 * authenticate identically to the web app.
 */
export default fp(async function jwtPlugin(app: FastifyInstance) {
  await app.register(fastifyJwt, {
    secret: env.JWT_ACCESS_SECRET,
    sign: { expiresIn: env.JWT_ACCESS_TTL },
  });
});

/** Shape of the JWT payload once real founder accounts exist (Phase 1). */
export interface AccessTokenPayload {
  founderId: string;
  mfaVerified: boolean;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: AccessTokenPayload;
    user: AccessTokenPayload;
  }
}

import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import { env } from '../config/env.js';

/**
 * Baseline security hardening (Architecture SEC-06):
 *  - CORS restricted to the configured web-app origin (and, later, whatever
 *    origin/scheme the Android app's WebView or API client uses).
 *  - Helmet's default security headers.
 *  - Global rate limiting, so brute-forcing login/MFA is throttled at the
 *    transport layer, not left to application code to remember to check.
 *
 * A stricter, route-specific rate limit for the login endpoint itself is a
 * Phase 1 concern (needs the real login route to attach it to).
 */
export default fp(async function securityPlugin(app: FastifyInstance) {
  await app.register(cors, {
    origin: env.CORS_ORIGIN.split(',').map((origin) => origin.trim()),
    credentials: true,
  });

  await app.register(helmet, {
    global: true,
  });

  // The plugin surfaces "limit exceeded" by THROWING a FastifyError with
  // statusCode 429 — the global error handler (plugins/error-handler.ts)
  // shapes it onto the standard ErrorResponseDto contract like every other
  // error. No errorResponseBuilder here: exactly one place formats errors.
  await app.register(rateLimit, {
    max: env.RATE_LIMIT_MAX,
    timeWindow: env.RATE_LIMIT_WINDOW,
  });
});

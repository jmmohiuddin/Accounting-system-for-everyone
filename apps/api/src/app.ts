import Fastify, { type FastifyInstance } from 'fastify';
import { env } from './config/env.js';
import { genReqId, loggerOptions } from './config/logger.js';
import authPlugin from './plugins/auth.js';
import errorHandlerPlugin from './plugins/error-handler.js';
import jwtPlugin from './plugins/jwt.js';
import securityPlugin from './plugins/security.js';
import websocketPlugin from './plugins/websocket.js';
import healthRoutes from './routes/health.js';
import wsRoutes from './routes/ws.js';

/**
 * Builds (but does not start) the Fastify app. Separated from `index.ts` so
 * tests can build an app instance with `.inject()` without binding a real
 * port (see test/health.test.ts).
 */
export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: loggerOptions,
    genReqId,
    trustProxy: true,
  });

  // Order matters: error handling first, then security, then auth, then
  // realtime, then routes — each later plugin can assume the earlier ones
  // are in place.
  await app.register(errorHandlerPlugin);
  await app.register(securityPlugin);
  await app.register(jwtPlugin);
  await app.register(authPlugin);
  await app.register(websocketPlugin);

  await app.register(healthRoutes, { prefix: '/api/v1' });
  await app.register(wsRoutes, { prefix: '/api/v1' });

  return app;
}

export { env };

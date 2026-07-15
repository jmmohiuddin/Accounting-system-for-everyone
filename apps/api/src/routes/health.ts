import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma.js';

/**
 * Infrastructure smoke-test endpoint — proves the API is up and can reach
 * Postgres through Prisma. No business meaning; Phase 1 does not depend on
 * this route beyond it existing.
 */
export default async function healthRoutes(app: FastifyInstance) {
  app.get('/health', async () => {
    return { status: 'ok', service: 'nfos-api', time: new Date().toISOString() };
  });

  app.get('/health/db', async (_request, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', database: 'reachable' };
    } catch (err) {
      app.log.error({ err }, 'database health check failed');
      return reply.status(503).send({ status: 'error', database: 'unreachable' });
    }
  });
}

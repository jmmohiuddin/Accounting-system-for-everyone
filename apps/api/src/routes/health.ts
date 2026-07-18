import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma.js';

/**
 * Infrastructure probe endpoints — deliberately NOT controllers (no
 * business data, no services, no repositories) and deliberately
 * unauthenticated: load balancers, container orchestrators, and uptime
 * monitors must be able to call these before any founder has logged in.
 * The direct Prisma ping here is an infrastructure health check ("can this
 * process reach its database at all"), not domain persistence — the
 * repository layer is for aggregates, not for SELECT 1.
 *
 *  - /health        process is up (original contract, unchanged — always
 *                   200 when the process responds; never depends on the DB)
 *  - /health/live   liveness: alias of the same "process responds" fact
 *  - /health/ready  readiness: safe to route real traffic (db reachable)
 *  - /health/db     the original db probe, unchanged
 *  - /metrics       in-process per-route counters/latency (plugins/metrics.ts);
 *                   contains route patterns and timings only, never business data
 */
export default async function healthRoutes(app: FastifyInstance) {
  async function dbReachable(): Promise<boolean> {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return true;
    } catch (err) {
      app.log.error({ err }, 'database health check failed');
      return false;
    }
  }

  app.get('/health', async () => {
    return { status: 'ok', service: 'nfos-api', time: new Date().toISOString() };
  });

  app.get('/health/live', async () => {
    return { status: 'ok' };
  });

  app.get('/health/ready', async (_request, reply) => {
    const db = await dbReachable();
    return reply.status(db ? 200 : 503).send({
      status: db ? 'ok' : 'unavailable',
      database: db ? 'reachable' : 'unreachable',
    });
  });

  app.get('/health/db', async (_request, reply) => {
    const db = await dbReachable();
    return reply
      .status(db ? 200 : 503)
      .send({ status: db ? 'ok' : 'error', database: db ? 'reachable' : 'unreachable' });
  });

  app.get('/metrics', async () => app.metricsSnapshot());
}

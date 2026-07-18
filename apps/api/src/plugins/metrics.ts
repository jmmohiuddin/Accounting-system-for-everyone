import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';

/**
 * Minimal in-process metrics — per-route request counts, error counts, and
 * latency aggregates, collected by an onResponse hook and exposed as a
 * plain JSON snapshot. Deliberately NOT a Prometheus/OpenTelemetry
 * dependency at this stage: a private two-founder system needs "is
 * anything slow or failing, per route" answerable, not a metrics pipeline.
 * The hook shape is the extension point — if a real metrics backend is
 * ever adopted, it plugs in here without touching any route.
 *
 * Route label uses the ROUTE PATTERN (`/api/v1/journal/:id`), never the
 * raw URL, so ids/params can't blow up label cardinality or leak into
 * metrics output.
 */

interface RouteMetric {
  count: number;
  errorCount: number;
  totalDurationMs: number;
  maxDurationMs: number;
}

export default fp(async function metricsPlugin(app: FastifyInstance) {
  const metrics = new Map<string, RouteMetric>();
  const startedAt = new Date();

  app.addHook('onResponse', async (request, reply) => {
    const route = `${request.method} ${request.routeOptions.url ?? 'unmatched'}`;
    const durationMs = reply.elapsedTime;

    const entry = metrics.get(route) ?? {
      count: 0,
      errorCount: 0,
      totalDurationMs: 0,
      maxDurationMs: 0,
    };
    entry.count += 1;
    if (reply.statusCode >= 500) {
      entry.errorCount += 1;
    }
    entry.totalDurationMs += durationMs;
    entry.maxDurationMs = Math.max(entry.maxDurationMs, durationMs);
    metrics.set(route, entry);
  });

  app.decorate('metricsSnapshot', () => ({
    startedAt: startedAt.toISOString(),
    uptimeSeconds: Math.round((Date.now() - startedAt.getTime()) / 1000),
    routes: [...metrics.entries()]
      .map(([route, m]) => ({
        route,
        count: m.count,
        errorCount: m.errorCount,
        avgDurationMs: Number((m.totalDurationMs / m.count).toFixed(2)),
        maxDurationMs: Number(m.maxDurationMs.toFixed(2)),
      }))
      .sort((a, b) => a.route.localeCompare(b.route)),
  }));
});

export interface MetricsSnapshot {
  startedAt: string;
  uptimeSeconds: number;
  routes: {
    route: string;
    count: number;
    errorCount: number;
    avgDurationMs: number;
    maxDurationMs: number;
  }[];
}

declare module 'fastify' {
  interface FastifyInstance {
    metricsSnapshot: () => MetricsSnapshot;
  }
}

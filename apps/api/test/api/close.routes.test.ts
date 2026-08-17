import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { getSeededFounders, isLiveDatabaseAvailable } from '../helpers/db-test.js';

/**
 * The Period Close routes over real HTTP dispatch.
 *
 * Registered onto `buildApp()` HERE rather than inside app.ts: this slice
 * ships the route file and leaves its registration to integration, so the
 * suite mounts the same plugin the same way the app will (`prefix:
 * '/api/v1'`, after every plugin in the chain) and proves it composes.
 *
 * WRITE-SAFETY. This suite runs against the live database and the journal
 * is immutable (Trigger 5), so it deliberately exercises only paths that
 * commit NOTHING: authentication, validation, and not-found. Starting a
 * close would move the seeded statutory period's status for real. The
 * close's actual behaviour is covered against a rolled-back transaction in
 * test/services/close-service/ and test/scenarios/s15-period-close.test.ts.
 */

const dbAvailable = await isLiveDatabaseAvailable();
const UNKNOWN_PERIOD_ID = '00000000-0000-0000-0000-000000000000';

describe.skipIf(!dbAvailable)('Period Close routes (live database)', () => {
  let app: FastifyInstance;
  let token: string;

  beforeAll(async () => {
    // `buildApp()` registers closeRoutes itself now that the plugin is
    // wired into src/app.ts. Registering it again here would raise
    // "Method 'POST' already declared" — and asserting the endpoints mount
    // is more meaningful against the REAL app than against a copy this test
    // wired up for itself.
    app = await buildApp();
    const { maruf } = await getSeededFounders(prisma);
    token = app.jwt.sign({ founderId: maruf.id, mfaVerified: true });
  });

  afterAll(async () => {
    await app.close();
  });

  it('registers every close endpoint under /api/v1', () => {
    // Asserted with `hasRoute`, which asks the router directly, rather than
    // by string-matching `printRoutes`. That output is a COMPRESSED RADIX
    // TREE: stripping its box-drawing characters only yields whole paths
    // while a branch happens to be unsplit. Adding `GET /close/periods`
    // split `periods/:periodId/...` into `periods` + `current` +
    // `:periodId/...`, and every assertion here failed while all ten routes
    // were mounted correctly — a test reporting a defect that did not
    // exist. The router's own answer cannot drift with the print format.
    for (const [method, url] of [
      ['GET', '/api/v1/close/periods'],
      ['GET', '/api/v1/close/periods/current'],
      ['POST', '/api/v1/close/periods/:periodId/start'],
      ['GET', '/api/v1/close/periods/:periodId/checklist'],
      ['POST', '/api/v1/close/periods/:periodId/checklist/:itemKey/complete'],
      ['POST', '/api/v1/close/periods/:periodId/checklist/:itemKey/skip'],
      ['POST', '/api/v1/close/periods/:periodId/closing-entries'],
      ['POST', '/api/v1/close/periods/:periodId/lock'],
      ['POST', '/api/v1/close/periods/:periodId/reopen'],
      ['GET', '/api/v1/close/periods/:periodId/runs'],
      ['POST', '/api/v1/close/periods'],
      ['POST', '/api/v1/close/periods/:periodId/year-end'],
      ['POST', '/api/v1/close/prior-period-adjustments'],
    ] as const) {
      expect(app.hasRoute({ method, url }), `${method} ${url} is not mounted`).toBe(true);
    }
  });

  it('does not mount a close endpoint that was never written', () => {
    // Proves the check above can fail (R-09). Without this, `hasRoute`
    // silently returning true for everything would look like ten passes.
    expect(app.hasRoute({ method: 'DELETE', url: '/api/v1/close/periods' })).toBe(false);
  });

  it('rejects every close endpoint without a token', async () => {
    // Each request carries a VALID body where the route has one — Fastify
    // validates the schema before the preHandler runs, so an invalid body
    // would 400 first and the test would never reach the auth check it is
    // actually about.
    for (const [method, url, payload] of [
      ['GET', `/api/v1/close/periods/${UNKNOWN_PERIOD_ID}/checklist`, undefined],
      ['POST', `/api/v1/close/periods/${UNKNOWN_PERIOD_ID}/start`, undefined],
      ['POST', `/api/v1/close/periods/${UNKNOWN_PERIOD_ID}/closing-entries`, undefined],
      ['POST', `/api/v1/close/periods/${UNKNOWN_PERIOD_ID}/lock`, undefined],
      ['POST', `/api/v1/close/periods/${UNKNOWN_PERIOD_ID}/reopen`, { reason: 'x' }],
      ['POST', `/api/v1/close/periods/${UNKNOWN_PERIOD_ID}/year-end`, undefined],
      ['POST', '/api/v1/close/periods', { fiscalYear: 2099 }],
      [
        'POST',
        '/api/v1/close/prior-period-adjustments',
        {
          priorFiscalPeriodId: UNKNOWN_PERIOD_ID,
          reason: 'x',
          lines: [
            { accountId: UNKNOWN_PERIOD_ID, debit: '1.00' },
            { accountId: UNKNOWN_PERIOD_ID, credit: '1.00' },
          ],
        },
      ],
    ] as const) {
      const response = await app.inject({ method, url, ...(payload ? { payload } : {}) });
      expect(response.statusCode, `${method} ${url}`).toBe(401);
    }
  });

  it('rejects a malformed period id before reaching the service', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/close/periods/not-a-uuid/checklist',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(400);
  });

  it('rejects a reopen with no reason (FR-144)', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/api/v1/close/periods/${UNKNOWN_PERIOD_ID}/reopen`,
      headers: { authorization: `Bearer ${token}` },
      payload: { reason: '' },
    });
    expect(response.statusCode).toBe(400);
  });

  it('reports an unknown period as 404 on the checklist', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/close/periods/${UNKNOWN_PERIOD_ID}/checklist`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(404);
  });

  /**
   * The DTO gained six fields with the period grid (granularity, year label,
   * and the four audit columns), and a Fastify response schema SERIALISES
   * through itself — so a contract that forgot one of them would not merely
   * omit it, it would strip it from every close screen at once. Read through
   * the real route rather than asserted against the DTO function, because the
   * schema is the half that can silently drop a field.
   */
  it('serialises the new fiscal-period fields on GET /close/periods', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/close/periods',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(200);

    const periods = response.json() as Record<string, unknown>[];
    expect(periods.length).toBeGreaterThanOrEqual(1);
    for (const period of periods) {
      expect(Object.keys(period).sort()).toEqual([
        'closedAt',
        'closedByFounderId',
        'fiscalYear',
        'id',
        'lockedAt',
        'lockedByFounderId',
        'periodEnd',
        'periodStart',
        'periodType',
        'reopenReason',
        'reopenedAt',
        'status',
      ]);
    }
    // The seeded row is the whole statutory year, and the migration backfilled
    // it as one — labelled by the calendar year it starts in.
    const seeded = periods.find((p) => p.periodType === 'YEAR');
    expect(seeded).toBeDefined();
    expect(typeof seeded!.fiscalYear).toBe('number');
    expect(String(seeded!.periodStart).slice(5, 10)).toBe('07-01');
  });

  it('rejects a financial year outside the range a founder could mean', async () => {
    // 1999 and 2201 are both refused by the schema, before the service is
    // reached and before anything is written — which is why this is safe to
    // run against the live database.
    for (const fiscalYear of [1999, 2201, 2026.5]) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/close/periods',
        headers: { authorization: `Bearer ${token}` },
        payload: { fiscalYear },
      });
      expect(response.statusCode, `fiscalYear ${fiscalYear}`).toBe(400);
    }
  });

  it('refuses to reopen a financial year that is already open, writing nothing', async () => {
    const seeded = await prisma.fiscalPeriod.findFirstOrThrow({ where: { periodType: 'YEAR' } });
    const before = await prisma.fiscalPeriod.count();

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/close/periods',
      headers: { authorization: `Bearer ${token}` },
      payload: { fiscalYear: seeded.fiscalYear },
    });

    expect(response.statusCode).toBe(409);
    expect(await prisma.fiscalPeriod.count()).toBe(before);
  });

  it('rejects a prior-period adjustment that cannot balance', async () => {
    // One line can never balance, so Trigger 1 would reject it after a round
    // trip. Refusing in the schema says so before anything is attempted.
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/close/prior-period-adjustments',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        priorFiscalPeriodId: UNKNOWN_PERIOD_ID,
        reason: 'x',
        lines: [{ accountId: UNKNOWN_PERIOD_ID, debit: '1.00' }],
      },
    });
    expect(response.statusCode).toBe(400);
  });

  it('reports an unknown prior period as 404, not as a silent no-op', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/close/prior-period-adjustments',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        priorFiscalPeriodId: UNKNOWN_PERIOD_ID,
        reason: 'A correction for a period that does not exist',
        lines: [
          { accountId: UNKNOWN_PERIOD_ID, debit: '1.00' },
          { accountId: UNKNOWN_PERIOD_ID, credit: '1.00' },
        ],
      },
    });
    expect(response.statusCode).toBe(404);
  });

  it('lists close runs for a real period — empty until one is started', async () => {
    const period = await prisma.fiscalPeriod.findFirstOrThrow();
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/close/periods/${period.id}/runs`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(200);
    expect(Array.isArray(response.json())).toBe(true);
  });
});

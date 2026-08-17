import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { getSeededFounders, isLiveDatabaseAvailable } from '../helpers/db-test.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * Route-level cover for the ratio endpoints (M17, FR-160…FR-166).
 *
 * The scenario suites prove the FIGURES are right
 * (ratio-service/ratio-math.test.ts and ratio.service.test.ts, both with
 * hand-computed expectations). This suite proves the WIRE FORMAT is right,
 * which no service-level test can: every response goes through a Zod schema
 * that STRIPS any field the schema does not declare, so a mapper that
 * produces a field the schema forgot loses it silently between the service
 * and the browser.
 *
 * That risk is the whole reason this file exists here rather than being
 * folded into a service test. §28's requirement is that five things ship
 * together — and "the limitation was mapped correctly and dropped by the
 * serializer" is exactly the failure that would leave a bare number on a
 * founder's screen with every unit test passing.
 *
 * Read-only throughout: it posts nothing.
 */
describe.skipIf(!dbAvailable)('Financial ratio routes (live database)', () => {
  let app: FastifyInstance;
  let token: string;

  beforeAll(async () => {
    app = await buildApp();
    const { maruf } = await getSeededFounders(prisma);
    token = app.jwt.sign({ founderId: maruf.id, mfaVerified: true });
  });

  afterAll(async () => {
    await app.close();
  });

  const auth = () => ({ authorization: `Bearer ${token}` });
  const PERIOD = 'startDate=2026-08-01&endDate=2026-08-15';

  async function ratios() {
    const res = await app.inject({ url: `/api/v1/ratios?${PERIOD}`, headers: auth() });
    expect(res.statusCode).toBe(200);
    return res.json();
  }

  it('requires a founder, like every other report', async () => {
    const res = await app.inject({ url: `/api/v1/ratios?${PERIOD}` });
    expect(res.statusCode).toBe(401);
  });

  it('returns all eleven ratios, each with all five parts of §28 intact on the wire', async () => {
    const body = await ratios();
    expect(body.ratios).toHaveLength(11);
    expect(body.basis).toBe('ACCRUAL');
    expect(typeof body.basisNote).toBe('string');

    for (const ratio of body.ratios) {
      // Parts 2, 3 and 5 are present whether or not there is a value —
      // these three are the ones a serializer omission would silently drop.
      expect(typeof ratio.formula).toBe('string');
      expect(ratio.formula.length).toBeGreaterThan(0);
      expect(Array.isArray(ratio.inputs)).toBe(true);
      expect(ratio.inputs.length).toBeGreaterThan(0);
      expect(typeof ratio.limitation).toBe('string');
      expect(ratio.limitation.length).toBeGreaterThan(0);

      // Parts 1 and 4 travel together, and `presented` is the gate.
      expect(ratio.value === null).toBe(ratio.display === null);
      expect(ratio.value === null).toBe(ratio.reading === null);
      expect(ratio.value === null).toBe(ratio.unavailable !== null);
      expect(ratio.presented).toBe(ratio.value !== null);

      if (ratio.unavailable) {
        expect(ratio.unavailable.label).not.toBe('');
        expect(ratio.unavailable.label).not.toBe('0');
        expect(ratio.unavailable.sentence.length).toBeGreaterThan(0);
      }
    }
  });

  // ── This test used to assert the OPPOSITE, and the change is the point ──
  //
  // It read: 'says "no inventory is tracked" on the two stock ratios — this
  // chart binds no stock account'. That was true, and `ratio-inputs.ts` said
  // so beside the line that decided it: "No account carries `INVENTORY` in
  // this build — there is no inventory engine (M10 is Phase 2) — so this is
  // false today and becomes true on its own the day one is bound, with no
  // change to this file."
  //
  // M10 bound it. `1350 Inventory` is seeded, so the shipped chart now
  // TRACKS stock and holds none of it — which is the empty-shelf retailer,
  // not the service business, and FR-164's whole second case is that those
  // two must not be told the same thing. The engine changed its answer with
  // no edit, exactly as that comment predicted; this test is the assertion
  // that had to follow.
  //
  // The `NO_INVENTORY_TRACKED` path is NOT lost with it: it is covered
  // against hand-built inputs in `ratio-math.test.ts` and against a service
  // chart in `ratio.service.test.ts`, both of which construct a chart with
  // no INVENTORY role rather than depending on this build not having one.
  it('says "not meaningful" on the two stock ratios — the chart tracks stock and holds none', async () => {
    const body = await ratios();
    const find = (key: string) => body.ratios.find((ratio: { key: string }) => ratio.key === key);

    for (const key of ['INVENTORY_TURNOVER', 'INVENTORY_PERIOD']) {
      const ratio = find(key);
      expect(ratio.value).toBeNull();
      // A division that cannot be done, not a question that does not apply.
      expect(ratio.unavailable.code).toBe('ZERO_DENOMINATOR');
      expect(ratio.unavailable.label).toBe('not meaningful');
      // The distinction that matters, asserted from the other side now:
      // this business is not being told it has no stock to have.
      expect(ratio.unavailable.label).not.toBe('no inventory is tracked');
    }
  });

  it('ships both endpoints of every averaged input (FR-165)', async () => {
    const body = await ratios();
    const roa = body.ratios.find((ratio: { key: string }) => ratio.key === 'RETURN_ON_ASSETS');
    const averaged = roa.inputs.find((input: { endpoints: unknown }) => input.endpoints !== null);
    expect(averaged).toBeDefined();
    expect(averaged.endpoints.opening).toMatch(/^-?\d+\.\d{2}$/);
    expect(averaged.endpoints.closing).toMatch(/^-?\d+\.\d{2}$/);
    expect(averaged.endpoints.openingLabel.length).toBeGreaterThan(0);
    expect(averaged.endpoints.closingLabel.length).toBeGreaterThan(0);
  });

  it('carries both halves of the leverage trade-off (FR-166)', async () => {
    const body = await ratios();
    expect(body.leverage.upside.length).toBeGreaterThan(80);
    expect(body.leverage.downside.length).toBeGreaterThan(80);
    expect(body.leverage.heading.length).toBeGreaterThan(0);
  });

  it('refuses a basis rather than accepting one it cannot apply', async () => {
    // A ratio divides a period's earnings by a position's balances, and
    // this system produces no money-movement Balance Sheet for the second
    // half of that to come from. Refused at the schema rather than
    // swallowed.
    const res = await app.inject({
      url: `/api/v1/ratios?${PERIOD}&basis=CASH`,
      headers: auth(),
    });
    expect(res.statusCode).toBe(400);
  });

  it('GET /ratios/trend returns points oldest first with a label on each', async () => {
    const res = await app.inject({
      url: `/api/v1/ratios/trend?${PERIOD}&periods=3`,
      headers: auth(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.points).toHaveLength(3);
    for (const point of body.points) {
      expect(typeof point.label).toBe('string');
      expect(point.values).toHaveLength(11);
      for (const entry of point.values) {
        expect(entry.value === null).toBe(entry.unavailableLabel !== null);
      }
    }
    const dates = body.points.map((point: { periodEnd: string }) => point.periodEnd);
    expect([...dates].sort()).toEqual(dates);
  });
});

import { describe, expect, it } from 'vitest';
import { isLiveDatabaseAvailable } from './helpers/db-test.js';
import { databaseGateVerdict, noDatabaseIsAllowed } from './helpers/db-gate.js';

/**
 * THE GUARD THAT STOPS THIS SUITE FROM SILENTLY BECOMING A NO-OP.
 *
 * Every database-dependent suite here is `describe.skipIf(!dbAvailable)`,
 * and `test/global-setup.ts` returns early when nothing is reachable. So
 * without this file, losing the database does not fail the build — it
 * deletes ~400 of the ~1040 tests and reports green.
 *
 * `helpers/db-gate.ts` holds the reasoning and the verdict function; this
 * file applies it to the real machine and proves it can fail.
 *
 * Deliberately NOT itself gated on `dbAvailable` — a guard that skips when
 * the thing it guards against happens is not a guard.
 */

const dbAvailable = await isLiveDatabaseAvailable();

describe('database-gated suites actually ran', () => {
  it('a live database was reachable (or ALLOW_NO_DB=1 was set deliberately)', () => {
    const verdict = databaseGateVerdict(dbAvailable, noDatabaseIsAllowed());
    // The message is the whole point of the failure, so it is asserted
    // through `toBe(true)` on a value carrying it rather than a bare
    // `expect(ok).toBe(true)` that would print "expected false to be true".
    expect(verdict.ok, verdict.message).toBe(true);
  });

  /**
   * R-09 — the check is provably able to fail.
   *
   * The corrupt state is manufactured directly: "no database reachable, and
   * nobody said that was expected". Without this, the guard above could be
   * unconditionally true — `return { ok: true }` would pass it on every
   * machine that has PostgreSQL, which is every machine that runs it.
   */
  describe('the guard can fail (R-09)', () => {
    it('FAILS when no database is reachable and no opt-out was given', () => {
      const verdict = databaseGateVerdict(false, false);
      expect(verdict.ok).toBe(false);
      // Names the consequence, not just the condition — someone reading a
      // red CI log needs to know 400 tests vanished, not merely that a
      // connection failed.
      expect(verdict.message).toContain('SKIPPED');
      expect(verdict.message).toContain('ALLOW_NO_DB=1');
    });

    it('PASSES when no database is reachable but the opt-out was given', () => {
      expect(databaseGateVerdict(false, true).ok).toBe(true);
    });

    it('PASSES when a database is reachable, opt-out or not', () => {
      expect(databaseGateVerdict(true, false).ok).toBe(true);
      expect(databaseGateVerdict(true, true).ok).toBe(true);
    });
  });

  describe('the opt-out is exactly ALLOW_NO_DB=1', () => {
    it('is off when unset, and off for values that read as off', () => {
      expect(noDatabaseIsAllowed({})).toBe(false);
      expect(noDatabaseIsAllowed({ ALLOW_NO_DB: '0' })).toBe(false);
      expect(noDatabaseIsAllowed({ ALLOW_NO_DB: 'false' })).toBe(false);
      // Not truthiness: '0' and 'false' are the two values most likely to
      // be typed by someone meaning to DISABLE the opt-out, and under a
      // truthy check both would silently enable it.
      expect(noDatabaseIsAllowed({ ALLOW_NO_DB: '' })).toBe(false);
    });

    it('is on only for the exact value', () => {
      expect(noDatabaseIsAllowed({ ALLOW_NO_DB: '1' })).toBe(true);
    });
  });
});

/**
 * The per-run database namespace (`test/global-setup.ts`) only works if the
 * prefix global setup resolved actually reaches the workers — it is written
 * to `process.env.NFOS_TEST_DB_PREFIX` there, and workers are forked
 * afterwards and inherit it.
 *
 * If that inheritance ever breaks, the worker computes `nfos_test_w<n>`,
 * finds no such database, and every DB-gated suite skips: green build,
 * nothing checked. The guard above already catches that, but only as a
 * generic "no database". This one names the actual cause, which is the
 * difference between a five-minute fix and an afternoon.
 */
describe('per-run database namespace reached this worker', () => {
  it.skipIf(!dbAvailable)('the worker database name matches the resolved prefix', () => {
    const prefix = process.env.NFOS_TEST_DB_PREFIX;
    const poolId = process.env.VITEST_POOL_ID;
    expect(
      prefix,
      'global-setup resolves a per-run prefix and writes it to NFOS_TEST_DB_PREFIX so ' +
        'forked workers inherit it. It is unset here, so that propagation broke.',
    ).toBeTruthy();

    // `test/setup.ts` rewrote DATABASE_URL's path to `<prefix>_w<poolId>`
    // before any test module was imported. Reading it back is the only
    // check that the two halves of the mechanism agree — global setup
    // CREATED that database, and this worker is CONNECTED to it.
    const database = new URL(process.env.DATABASE_URL!).pathname.slice(1);
    expect(database).toBe(`${prefix}_w${poolId}`);
  });
});

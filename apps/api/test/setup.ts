/**
 * Runs before every test file — before any test file's own imports, since
 * Vitest evaluates setupFiles first. Provides the minimum valid
 * environment so `src/config/env.ts`'s fail-fast validation doesn't
 * reject the test run for DB-independent tests.
 *
 * DB-dependent tests (trigger suites, ledger invariants, scenarios,
 * stress tests — see test/helpers/db-test.ts) need a REAL DATABASE_URL.
 * Loading apps/api/.env here, before the `??=` fallback below, means a
 * developer's real local Postgres connection string wins when a `.env`
 * file exists; the fallback below only kicks in when it doesn't (e.g.
 * CI without a live database), keeping DB-independent tests unaffected.
 */
try {
  process.loadEnvFile('.env');
} catch {
  // No .env present — fall through to the safe fake defaults below.
}

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgresql://test:test@localhost:5432/nfos_test?schema=public';
process.env.JWT_ACCESS_SECRET ??= 'test_access_secret_at_least_16_chars';
process.env.JWT_REFRESH_SECRET ??= 'test_refresh_secret_at_least_16_chars';
process.env.MFA_ENCRYPTION_KEY ??= '0'.repeat(64);
process.env.BACKUP_ENCRYPTION_KEY ??= '1'.repeat(64);
process.env.LOG_LEVEL = 'fatal';

/**
 * Point this worker at ITS OWN database (roadmap item 0.7).
 * `test/global-setup.ts` has already built `nfos_test_w<poolId>` for every
 * worker, each cloned from a freshly migrated and seeded template — see that
 * file for why per-worker isolation and not merely sequential execution.
 *
 * This must happen HERE and nowhere else: `src/lib/prisma.ts` constructs its
 * PrismaClient at module-evaluation time from `process.env.DATABASE_URL`, and
 * Vitest evaluates setupFiles before any test file's imports. This is the
 * last moment the value can still be changed, and the only one where
 * changing it affects every suite uniformly.
 *
 * Only the path is rewritten, so the host, credentials and query string a
 * developer configured in `.env` are preserved exactly as they set them.
 *
 * If global setup found no reachable database it never created these, the URL
 * below simply fails to connect, and `isLiveDatabaseAvailable()` treats that
 * as "skip the DB-gated suites" — the pre-existing behaviour on a machine
 * with no PostgreSQL.
 */
{
  const poolId = process.env.VITEST_POOL_ID;
  if (poolId) {
    const url = new URL(process.env.DATABASE_URL);
    // Must match test/global-setup.ts's workerDbName exactly, including the
    // NFOS_TEST_DB_PREFIX override — a mismatch points the worker at a
    // database that does not exist, and the suite SKIPS rather than fails.
    url.pathname = `/${process.env.NFOS_TEST_DB_PREFIX ?? 'nfos_test'}_w${poolId}`;
    process.env.DATABASE_URL = url.toString();
  }
}

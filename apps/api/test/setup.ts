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

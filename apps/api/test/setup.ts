/**
 * Runs before every test file. Provides the minimum valid environment so
 * `src/config/env.ts`'s fail-fast validation doesn't reject the test run —
 * tests never touch a real database or real secrets.
 */
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgresql://test:test@localhost:5432/nfos_test?schema=public';
process.env.JWT_ACCESS_SECRET ??= 'test_access_secret_at_least_16_chars';
process.env.JWT_REFRESH_SECRET ??= 'test_refresh_secret_at_least_16_chars';
process.env.LOG_LEVEL = 'fatal';

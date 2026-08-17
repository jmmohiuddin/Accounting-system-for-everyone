/**
 * The decision behind `test/db-availability-guard.test.ts`, extracted as a
 * pure function so R-09 can be met.
 *
 * R-09: *"Every verification check must be provably able to fail — a test
 * that manufactures the corrupt state and asserts detection."* A guard that
 * only ever runs against a healthy machine has never been shown to detect
 * anything. Keeping the verdict pure means the "no database, not allowed"
 * state can be manufactured as two booleans and the detection asserted,
 * without uninstalling PostgreSQL.
 */

export interface DatabaseGateVerdict {
  ok: boolean;
  /** Empty when ok. Written for whoever finds a red build, not for a log. */
  message: string;
}

/** The opt-out. `ALLOW_NO_DB=1` is for someone deliberately running the
 * DB-independent suites on a machine with no PostgreSQL. Exact-match on
 * '1' rather than truthiness, so `ALLOW_NO_DB=0` and `ALLOW_NO_DB=false`
 * mean what they obviously look like they mean. */
export function noDatabaseIsAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.ALLOW_NO_DB === '1';
}

/**
 * ── WHY THIS GUARD EXISTS ───────────────────────────────────────────────
 *
 * `test/global-setup.ts` returns early when no database is reachable, and
 * every DB-dependent suite is written as
 * `describe.skipIf(!dbAvailable)(...)`. Those two facts together mean that
 * losing the database does not fail the build — it DELETES roughly 400 of
 * the ~1040 tests in this suite, silently, and reports green.
 *
 * That is the worst failure mode a test suite has. A red build is
 * information; a green build that quietly stopped checking 40% of the
 * system is worse than no build at all, because it is trusted.
 *
 * Nothing in the test code enforced the database's presence. CI wires
 * PostgreSQL correctly today, so the hole is invisible — right up until
 * someone edits the CI workflow, drops the service container, sees green,
 * and merges. This guard converts that from a silent no-op into a failure
 * that names its own cause.
 *
 * It deliberately does NOT try to count how many tests ran. A threshold
 * would need updating every time a suite is added and would eventually be
 * loosened into meaninglessness. "Is the database there at all" is the
 * binary that actually matters, and it cannot rot.
 */
export function databaseGateVerdict(
  databaseAvailable: boolean,
  allowNoDatabase: boolean,
): DatabaseGateVerdict {
  if (databaseAvailable) {
    return { ok: true, message: '' };
  }
  if (allowNoDatabase) {
    return { ok: true, message: '' };
  }
  return {
    ok: false,
    message:
      'No live PostgreSQL database is reachable, so every database-gated suite in this ' +
      'run SKIPPED — roughly 400 of the ~1040 tests, including every trigger test, ' +
      'every ledger invariant and every scenario. The run would otherwise have ' +
      'reported GREEN while checking almost nothing.\n\n' +
      'Fix the database:\n' +
      '  - DATABASE_URL must point at a reachable PostgreSQL server (apps/api/.env).\n' +
      '  - In CI, confirm the postgres service container is still declared.\n\n' +
      'Or, if you are deliberately running only the DB-independent suites:\n' +
      '  ALLOW_NO_DB=1 npm run test -w apps/api',
  };
}

/* eslint-disable no-console -- vitest globalSetup has no logger; console is its only channel */
import { execFileSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { PrismaClient } from '@prisma/client';

/**
 * Per-worker database isolation (roadmap item 0.7).
 *
 * ── The problem this solves ─────────────────────────────────────────────
 *
 * Every database-dependent suite ran against ONE shared development
 * database, and roughly fifteen core-ledger tests failed intermittently
 * because of it. Measured on 2026-08-17: run with file parallelism, 8–13
 * tests fail and the failing SET CHANGES BETWEEN RUNS; run with
 * `--no-file-parallelism`, all 656 pass. That is not a hint, it is a
 * diagnosis — the tests were correct and the harness was not.
 *
 * There are actually two distinct failure modes, and it matters that they
 * are different, because the obvious fix only addresses one:
 *
 *   1. CONCURRENT CONTENTION. Parallel workers competing for the same rows —
 *      most sharply the reference-number counter row, which Trigger 6
 *      UPDATEs on every single entry insert, and which is therefore a
 *      guaranteed serialization conflict point under SERIALIZABLE.
 *
 *   2. COMMITTED POLLUTION. Several suites assert ABSOLUTE balances, so any
 *      test — or any stray script — that commits a row changes the expected
 *      answer for a different file. This has broken the suite twice
 *      historically (a leftover capital contribution broke 9 tests across 7
 *      files), and it happened again during this very roadmap: a diagnostic
 *      script committed one 500.00 capital contribution and 8 unrelated
 *      tests began failing.
 *
 * Running the files sequentially would fix (1) and NOT (2). Giving each
 * worker its own database, recreated from a template at the start of every
 * run, fixes both — and keeps the parallelism, which is why the suite still
 * finishes in seconds.
 *
 * ── How it works ────────────────────────────────────────────────────────
 *
 * Once per run: migrate + seed a TEMPLATE database. Then `CREATE DATABASE
 * <worker> TEMPLATE <template>` per worker, which PostgreSQL does as a file
 * copy — far faster than re-running 16 migrations and a seed per worker.
 *
 * test/setup.ts then points each worker's DATABASE_URL at its own database
 * before any test module is imported.
 *
 * If no database is reachable this is a NO-OP: the DB-independent suites
 * must keep running on a machine with no PostgreSQL, exactly as before.
 */

/**
 * Database namespace for this test run — UNIQUE PER RUN by default.
 *
 * ── Why this changed ────────────────────────────────────────────────────
 *
 * It used to be the fixed string `nfos_test`, with `NFOS_TEST_DB_PREFIX` as
 * an opt-in override for the concurrent-runs case. The reasoning was that a
 * per-run namespace "trades a loud immediate collision for silently leaked
 * databases". That reasoning was half right and the conclusion was wrong.
 *
 * The collision is not loud. Two runs against one PostgreSQL destroy each
 * other's databases, and the symptoms are: a seed dying mid-write with a
 * P2002 on `Founder.name`; `Database "nfos_test_w4" does not exist` from a
 * worker whose database was dropped underneath it; or — worst — a run where
 * the worker databases vanish and every DB-gated suite SKIPS, reporting
 * green. Two agents working in this repository on 2026-08-17 each lost time
 * to exactly this, chasing failures that belonged to the other.
 *
 * Nor is an opt-in override a fix. A convention that every person and every
 * CI job must remember is not isolation; it is isolation-shaped paperwork
 * that silently stops working the first time someone forgets, and the
 * failure then looks exactly like a real bug in their own change.
 *
 * So isolation is now automatic and the env var is a genuine override.
 *
 * ── How the name is derived, and why by PID ─────────────────────────────
 *
 * `nfos_test_p<pid of the vitest main process>`.
 *
 * PID rather than a random value, deliberately. This module is imported
 * TWICE per run — once by `vitest.config.ts` (for TEST_WORKER_COUNT) and
 * once by Vitest as the globalSetup module — and those are not guaranteed
 * to be the same module instance. A random value would therefore risk
 * differing between the two, which is precisely the class of bug that ends
 * in "the suite silently skipped everything". `process.pid` is identical in
 * both, because both are the same process, so the derivation is
 * deterministic no matter how many times this module is evaluated.
 *
 * It also propagates correctly. `setup()` writes the resolved value back to
 * `process.env.NFOS_TEST_DB_PREFIX`, and Vitest forks its workers AFTER
 * globalSetup, so each worker inherits it and `test/setup.ts` computes the
 * same worker database name. If that inheritance ever broke, every DB-gated
 * suite would skip — which is exactly the failure
 * `test/db-availability-guard.test.ts` now turns into a red build rather
 * than a silent green one.
 *
 * ── The override ────────────────────────────────────────────────────────
 *
 *   NFOS_TEST_DB_PREFIX=nfos_test_featureX npx vitest run
 *
 * Still honoured, unchanged, for anyone who wants a stable, inspectable
 * database name across runs. Explicit namespaces are never swept (see
 * `dropStaleRunDatabases`): a name you chose on purpose is yours to keep.
 */
const AUTO_PREFIX_STEM = 'nfos_test_p';
const DB_PREFIX = process.env.NFOS_TEST_DB_PREFIX ?? `${AUTO_PREFIX_STEM}${process.pid}`;
const TEMPLATE_DB = `${DB_PREFIX}_template`;
/** True when this run named its own namespace rather than inheriting one. */
const PREFIX_IS_AUTOMATIC = !process.env.NFOS_TEST_DB_PREFIX;

/**
 * How many worker databases exist — and, via vitest.config.ts, how many
 * workers Vitest is allowed to start. These two numbers MUST agree: a worker
 * with no database of its own silently finds nothing reachable, and
 * `isLiveDatabaseAvailable()` then SKIPS its entire suite rather than failing
 * it. Tests that quietly stop running are worse than tests that fail, so the
 * count is defined once, here, and imported by the config rather than
 * guessed in two places.
 *
 * `availableParallelism()` is the same source Vitest's own default uses.
 * Capped because each database is a real file-copy of the template.
 */
export const TEST_WORKER_COUNT = Math.max(1, Math.min(availableParallelism(), 16));

/** Worker databases are named by pool id; see test/setup.ts. */
export function workerDbName(poolId: string): string {
  return `${DB_PREFIX}_w${poolId}`;
}

function adminUrl(databaseUrl: string, database: string): string {
  const url = new URL(databaseUrl);
  url.pathname = `/${database}`;
  url.search = '';
  return url.toString();
}

/** Uses PrismaClient rather than a raw `pg` connection deliberately: `pg`
 * is not a dependency of this workspace, and adding a database driver purely
 * for test scaffolding would be a production dependency added for a
 * non-production reason. */
async function canConnect(url: string): Promise<boolean> {
  const client = new PrismaClient({ datasourceUrl: url });
  try {
    await client.$queryRawUnsafe('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await client.$disconnect();
  }
}

/** Each statement is issued separately: CREATE DATABASE and DROP DATABASE
 * cannot run inside a transaction block, and a multi-statement string would
 * be sent as one. */
async function run(url: string, statements: string[]): Promise<void> {
  const client = new PrismaClient({ datasourceUrl: url });
  try {
    for (const sql of statements) {
      await client.$executeRawUnsafe(sql);
    }
  } finally {
    await client.$disconnect();
  }
}

/**
 * Sweep databases left behind by runs that never reached `teardown()` —
 * killed with Ctrl-C, crashed, or terminated by CI.
 *
 * This is the cost of a per-run namespace and the reason the old comment
 * gave for avoiding one. It is a real cost, so it is paid here rather than
 * left to accumulate: without this, every interrupted run would strand a
 * template plus N worker databases on the server forever.
 *
 * ── What is safe to drop, and how that is decided ───────────────────────
 *
 * ONLY names matching the auto-generated shape `nfos_test_p<pid>_...`, and
 * only when no process with that pid is currently alive. `process.kill(pid,
 * 0)` sends no signal; it just asks whether the pid exists, which is the
 * standard liveness probe. The database server is reached over the same
 * `DATABASE_URL` the developer uses locally, so "is this pid alive" is
 * being asked on the machine that owns those pids.
 *
 * Three deliberate exclusions:
 *   - This run's own namespace is never swept, even though its pid is (of
 *     course) alive — belt and braces, since setup() drops and recreates it
 *     immediately afterwards anyway.
 *   - A namespace whose pid is alive belongs to a CONCURRENTLY RUNNING test
 *     run. Dropping it would recreate the exact defect this whole change
 *     exists to remove.
 *   - An explicit `NFOS_TEST_DB_PREFIX` namespace is never swept, and a run
 *     using one sweeps nothing at all. A name someone chose deliberately may
 *     be a database they intend to keep and inspect; guessing otherwise
 *     risks destroying data on a shared server, which is not a risk test
 *     scaffolding gets to take.
 *
 * Best-effort throughout: a sweep failure must never fail the test run.
 * Anything it misses is picked up by the next run.
 */
async function dropStaleRunDatabases(postgresUrl: string): Promise<void> {
  if (!PREFIX_IS_AUTOMATIC) return;

  try {
    const client = new PrismaClient({ datasourceUrl: postgresUrl });
    let names: string[];
    try {
      const rows = await client.$queryRawUnsafe<{ datname: string }[]>(
        `SELECT datname FROM pg_database WHERE datname LIKE '${AUTO_PREFIX_STEM}%'`,
      );
      names = rows.map((row) => row.datname);
    } finally {
      await client.$disconnect();
    }

    const stale = names.filter((name) => {
      if (name.startsWith(`${DB_PREFIX}_`) || name === DB_PREFIX) return false;
      const pid = pidFromAutoDbName(name);
      return pid !== null && !isProcessAlive(pid);
    });
    if (stale.length === 0) return;

    console.log(`[global-setup] dropping ${stale.length} database(s) left by interrupted runs`);
    for (const name of stale) {
      await run(postgresUrl, [`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`]);
    }
  } catch {
    // Deliberately swallowed. Sweeping is housekeeping; a permissions
    // problem or a race with another run's own teardown must not turn into
    // a failed test run.
  }
}

/** `nfos_test_p12345_w3` -> 12345. Null when the segment after the stem is
 * not a plain positive integer, so nothing unexpected is ever treated as a
 * droppable run database. */
function pidFromAutoDbName(name: string): number | null {
  const rest = name.slice(AUTO_PREFIX_STEM.length);
  const digits = /^(\d+)_/.exec(rest);
  if (!digits) return null;
  const pid = Number(digits[1]);
  return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
}

/** Signal 0 sends nothing; it only asks whether the pid exists. EPERM means
 * the process is alive but owned by another user — alive is alive, so that
 * counts as "do not touch". */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export async function setup(): Promise<void> {
  try {
    process.loadEnvFile('.env');
  } catch {
    /* no .env — handled below */
  }
  const baseUrl = process.env.DATABASE_URL;
  if (!baseUrl) return;

  // Workers are forked AFTER this function returns, and inherit this
  // process's environment. Writing the resolved prefix back here is what
  // makes `test/setup.ts` compute the same worker database names without
  // anyone having to set the variable by hand. Harmless when it was set
  // explicitly — the value is then identical to what is already there.
  process.env.NFOS_TEST_DB_PREFIX = DB_PREFIX;

  const postgresUrl = adminUrl(baseUrl, 'postgres');
  if (!(await canConnect(postgresUrl))) {
    console.log('[global-setup] no database reachable — DB-gated suites will skip');
    return;
  }

  await dropStaleRunDatabases(postgresUrl);

  const workers = TEST_WORKER_COUNT;
  console.log(
    `[global-setup] namespace "${DB_PREFIX}" — building template database + ${workers} worker databases…`,
  );

  // 1. Template: dropped and rebuilt every run, so a schema change or a
  //    previous run's committed rows can never leak into this one.
  await run(postgresUrl, [
    `DROP DATABASE IF EXISTS "${TEMPLATE_DB}" WITH (FORCE)`,
    `CREATE DATABASE "${TEMPLATE_DB}"`,
  ]);

  const templateUrl = adminUrl(baseUrl, TEMPLATE_DB);
  const childEnv = { ...process.env, DATABASE_URL: templateUrl };
  try {
    execFileSync('npx', ['prisma', 'migrate', 'deploy'], { env: childEnv, stdio: 'pipe' });
    execFileSync('npx', ['tsx', 'prisma/seed.ts'], { env: childEnv, stdio: 'pipe' });
  } catch (cause) {
    // This used to say "the usual cause is a second test run against the
    // same PostgreSQL server", because the database names were fixed and
    // concurrent runs destroyed each other. They are per-run now, so that
    // is no longer the usual cause and the message must not send the next
    // reader down a path that has been closed.
    //
    // What remains: a genuinely broken migration or seed (a schema change
    // mid-edit, an enum value the seed still writes after it was removed),
    // or a PostgreSQL server that accepts connections but refuses CREATE
    // DATABASE. Vitest reports the consequence as "no tests" — a run that
    // appears to have passed nothing rather than failed something — so the
    // underlying error is surfaced verbatim rather than swallowed.
    throw new Error(
      `[global-setup] failed to build the template database "${TEMPLATE_DB}".\n` +
        'Databases are namespaced per run, so this is NOT a collision with another ' +
        'test run. The usual causes are a migration or seed that cannot complete ' +
        '(check prisma/schema.prisma and prisma/seed.ts agree), or a server that ' +
        'refuses CREATE DATABASE for this user.\n' +
        `Underlying error: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
  }

  // 2. One database per worker, copied from the template.
  for (let i = 1; i <= workers; i++) {
    const db = workerDbName(String(i));
    await run(postgresUrl, [
      `DROP DATABASE IF EXISTS "${db}" WITH (FORCE)`,
      `CREATE DATABASE "${db}" TEMPLATE "${TEMPLATE_DB}"`,
    ]);
  }

  console.log('[global-setup] ready');
}

export async function teardown(): Promise<void> {
  const baseUrl = process.env.DATABASE_URL;
  if (!baseUrl) return;
  const postgresUrl = adminUrl(baseUrl, 'postgres');
  if (!(await canConnect(postgresUrl))) return;

  // Left behind deliberately on failure? No — a stale worker database is
  // exactly the kind of leftover state this whole mechanism exists to
  // prevent, and the template is rebuilt every run anyway. To inspect a
  // failure, re-run the single file: its database is rebuilt, not reused.
  for (let i = 1; i <= TEST_WORKER_COUNT; i++) {
    await run(postgresUrl, [`DROP DATABASE IF EXISTS "${workerDbName(String(i))}" WITH (FORCE)`]);
  }
  await run(postgresUrl, [`DROP DATABASE IF EXISTS "${TEMPLATE_DB}" WITH (FORCE)`]);
}

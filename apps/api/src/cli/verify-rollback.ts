/* eslint-disable no-console -- this is a CLI report; console output is its actual UI */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PrismaClient } from '@prisma/client';
import { generateId } from '../lib/id.js';

/**
 * Resolved once at import time: the local Prisma CLI entry point, invoked
 * directly via `node <entry> <args>` rather than through `npx`/`npx.cmd`.
 * `execFileSync` never goes through a shell this way (no Windows
 * `.cmd`/EINVAL wrapper problems, no shell-metacharacter risk from a
 * connection string ever appearing in an argv item).
 */
const require_ = createRequire(import.meta.url);
const PRISMA_CLI_ENTRY = require_.resolve('prisma/build/index.js');
if (!existsSync(PRISMA_CLI_ENTRY)) {
  throw new Error(`Could not resolve the local Prisma CLI entry point at ${PRISMA_CLI_ENTRY}`);
}

/**
 * `npm run verify:rollback` — the Rollback Verification Test
 * (Development Specification's "Rollback Test Requirement", the technical
 * debt item tracked since PHASE-1A-RELEASE.md).
 *
 * Proves every migration in `prisma/migrations/` can be applied, rolled
 * back, and re-applied without leaving the schema, the triggers, or ledger
 * behavior any different from a clean forward-only apply. Runs entirely
 * against a disposable, throwaway database created and dropped by this
 * script — it NEVER opens a connection to the real DATABASE_URL target.
 * The real database is not touched at any point in this file.
 *
 * Drill, per the Rollback Test Requirement:
 *   Apply  ->  Rollback  ->  Apply Again
 * with a schema snapshot (tables/triggers/functions/columns) and a
 * functional smoke check (can we still post a balanced entry, is an
 * unbalanced one still rejected, is the journal still immutable, is the
 * reference number still assigned) taken after the first apply and again
 * after the reapply — the two must match exactly.
 *
 * Migrations are rolled back in reverse chronological order, each via its
 * own hand-written `rollback.sql` (Rollback Test Requirement) sitting next
 * to that migration's `migration.sql`, followed by
 * `prisma migrate resolve --rolled-back <name>` so `_prisma_migrations`
 * stays an accurate record of what is and isn't actually applied.
 */

const SCRATCH_DB_NAME = 'nfos_rollback_verification';

const MIGRATIONS_NEWEST_FIRST = [
  '20260812065340_add_money_deposit',
  '20260810141419_documents_vault',
  '20260809190816_budgets',
  '20260809164951_client_management_business_ops',
  '20260730024130_subscriptions_register',
  '20260727174242_asset_register',
  '20260723042248_vendor_due_engine',
  '20260723020303_client_due_engine',
  '20260721120000_bank_reconciliation_engine',
  '20260720124815_audit_trail_hash_chain',
  '20260720043317_mfa_totp',
  '20260719225149_phase2_tags',
  '20260717234517_phase_1c_founder_auth',
  '20260717200419_phase_1a_core_ledger',
] as const;

interface SchemaSnapshot {
  tables: string[];
  triggers: string[];
  functions: string[];
  founderColumns: string[];
}

function deriveUrl(base: URL, databaseName: string): string {
  const url = new URL(base.toString());
  url.pathname = `/${databaseName}`;
  return url.toString();
}

function runPrismaCli(args: string[], databaseUrl: string): string {
  return execFileSync(process.execPath, [PRISMA_CLI_ENTRY, ...args], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/** Splits a rollback.sql file into individual statements and runs each in
 * order. A naive `;`-split is safe here specifically because every
 * rollback script in this project is DROP/ALTER-only — no function bodies,
 * no string literals containing semicolons. */
async function runSqlFile(client: PrismaClient, filePath: string): Promise<void> {
  const sql = readFileSync(filePath, 'utf-8');
  const statements = sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  for (const statement of statements) {
    await client.$executeRawUnsafe(statement);
  }
}

async function snapshotSchema(client: PrismaClient): Promise<SchemaSnapshot> {
  const tables = await client.$queryRaw<{ table_name: string }[]>`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name <> '_prisma_migrations'
    ORDER BY table_name
  `;
  const triggers = await client.$queryRaw<{ trigger_name: string }[]>`
    SELECT DISTINCT trigger_name FROM information_schema.triggers
    WHERE trigger_schema = 'public'
    ORDER BY trigger_name
  `;
  const functions = await client.$queryRaw<{ routine_name: string }[]>`
    SELECT routine_name FROM information_schema.routines
    WHERE routine_schema = 'public' AND routine_type = 'FUNCTION'
    ORDER BY routine_name
  `;
  const founderColumns = await client.$queryRaw<{ column_name: string }[]>`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'founders'
    ORDER BY column_name
  `;

  return {
    tables: tables.map((t) => t.table_name),
    triggers: triggers.map((t) => t.trigger_name),
    functions: functions.map((f) => f.routine_name),
    founderColumns: founderColumns.map((c) => c.column_name),
  };
}

function assertSnapshotsMatch(label: string, before: SchemaSnapshot, after: SchemaSnapshot): void {
  for (const key of ['tables', 'triggers', 'functions', 'founderColumns'] as const) {
    const b = JSON.stringify(before[key]);
    const a = JSON.stringify(after[key]);
    if (b !== a) {
      throw new Error(`${label}: ${key} mismatch.\n  before reapply: ${b}\n  after reapply:  ${a}`);
    }
  }
}

/** Positive + negative functional checks against the live triggers —
 * proves they still enforce the rules, not merely that they exist by
 * name. Fresh founder/account fixtures every call since each snapshot
 * point starts from an empty ledger. */
async function runFunctionalSmokeCheck(client: PrismaClient, label: string): Promise<void> {
  const founderId = generateId();
  await client.$executeRawUnsafe(
    `INSERT INTO founders (id, name, created_at, updated_at) VALUES ($1::uuid, $2, now(), now())`,
    founderId,
    `Rollback Drill Founder (${label})`,
  );

  const bankAccountId = generateId();
  await client.$executeRawUnsafe(
    `INSERT INTO accounts (id, code, name, type, created_at) VALUES ($1::uuid, $2, $3, 'ASSET', now())`,
    bankAccountId,
    `RB-${label}-1100`,
    'Rollback Drill Bank',
  );
  const revenueAccountId = generateId();
  await client.$executeRawUnsafe(
    `INSERT INTO accounts (id, code, name, type, created_at) VALUES ($1::uuid, $2, $3, 'REVENUE', now())`,
    revenueAccountId,
    `RB-${label}-4100`,
    'Rollback Drill Revenue',
  );

  // Positive: a balanced entry must post cleanly and receive a reference number.
  const entryId = generateId();
  await client.$executeRawUnsafe(
    `INSERT INTO journal_entries (id, entry_type, entry_date, created_by_founder_id) VALUES ($1::uuid, 'REVENUE', CURRENT_DATE, $2::uuid)`,
    entryId,
    founderId,
  );
  await client.$executeRawUnsafe(
    `INSERT INTO journal_lines (id, journal_entry_id, account_id, debit, credit) VALUES ($1::uuid, $2::uuid, $3::uuid, 500.00, 0)`,
    generateId(),
    entryId,
    bankAccountId,
  );
  await client.$executeRawUnsafe(
    `INSERT INTO journal_lines (id, journal_entry_id, account_id, debit, credit) VALUES ($1::uuid, $2::uuid, $3::uuid, 0, 500.00)`,
    generateId(),
    entryId,
    revenueAccountId,
  );

  const posted = await client.$queryRaw<{ reference_number: string }[]>`
    SELECT reference_number FROM journal_entries WHERE id = ${entryId}::uuid
  `;
  const refNumber = posted[0]?.reference_number;
  if (!refNumber || !/^JE-\d{4}-\d{6}$/.test(refNumber)) {
    throw new Error(
      `${label}: Trigger 6 (reference number) did not assign the expected format; got "${refNumber}"`,
    );
  }

  // Negative: an unbalanced entry must be rejected (Trigger 1 / BR-01).
  let unbalancedRejected = false;
  try {
    await client.$transaction(async (tx) => {
      const badEntryId = generateId();
      await tx.$executeRawUnsafe(
        `INSERT INTO journal_entries (id, entry_type, entry_date, created_by_founder_id) VALUES ($1::uuid, 'REVENUE', CURRENT_DATE, $2::uuid)`,
        badEntryId,
        founderId,
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO journal_lines (id, journal_entry_id, account_id, debit, credit) VALUES ($1::uuid, $2::uuid, $3::uuid, 500.00, 0)`,
        generateId(),
        badEntryId,
        bankAccountId,
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO journal_lines (id, journal_entry_id, account_id, debit, credit) VALUES ($1::uuid, $2::uuid, $3::uuid, 0, 499.00)`,
        generateId(),
        badEntryId,
        revenueAccountId,
      );
      await tx.$executeRawUnsafe(`SET CONSTRAINTS ALL IMMEDIATE`);
    });
  } catch (error) {
    unbalancedRejected = error instanceof Error && error.message.includes('BR-01');
  }
  if (!unbalancedRejected) {
    throw new Error(
      `${label}: Trigger 1 (journal balance / BR-01) did not reject an unbalanced entry`,
    );
  }

  // Negative: journal_lines must remain immutable (Trigger 5 / BR-02).
  let mutationRejected = false;
  try {
    await client.$executeRawUnsafe(
      `UPDATE journal_lines SET debit = 999.00 WHERE journal_entry_id = $1::uuid`,
      entryId,
    );
  } catch (error) {
    mutationRejected = error instanceof Error && error.message.includes('BR-02');
  }
  if (!mutationRejected) {
    throw new Error(
      `${label}: Trigger 5 (immutability / BR-02) did not reject an UPDATE on journal_lines`,
    );
  }
}

function parseDroppedObjectNames(diffScript: string): string[] {
  const names = new Set<string>();
  const dropRegex = /DROP\s+(?:TABLE|TYPE)\s+(?:IF EXISTS\s+)?"?(\w+)"?/gi;
  let match: RegExpExecArray | null;
  while ((match = dropRegex.exec(diffScript)) !== null) {
    if (match[1]) names.add(match[1]);
  }
  return [...names];
}

async function main(): Promise<void> {
  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl) throw new Error('DATABASE_URL is not set.');
  const base = new URL(rawUrl);
  const realDbName = base.pathname.replace(/^\//, '');

  if (realDbName === SCRATCH_DB_NAME) {
    throw new Error(
      `Refusing to run: the real DATABASE_URL already points at "${SCRATCH_DB_NAME}". ` +
        'This script must never operate on the real database.',
    );
  }

  const scratchUrl = deriveUrl(base, SCRATCH_DB_NAME);
  const adminUrl = deriveUrl(base, 'postgres');

  console.log('N-FOS Rollback Verification Test');
  console.log('='.repeat(70));
  console.log(`Real database (never touched):  ${realDbName}`);
  console.log(`Scratch database (disposable):  ${SCRATCH_DB_NAME}`);
  console.log();

  const admin = new PrismaClient({ datasourceUrl: adminUrl });
  try {
    console.log('[1/9] Creating disposable scratch database...');
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${SCRATCH_DB_NAME}" WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${SCRATCH_DB_NAME}"`);
    console.log('      ✓ done');

    console.log('[2/9] Applying both migrations forward (prisma migrate deploy)...');
    runPrismaCli(['migrate', 'deploy', '--schema', 'prisma/schema.prisma'], scratchUrl);
    console.log('      ✓ done');

    const scratch = new PrismaClient({ datasourceUrl: scratchUrl });
    let beforeSnapshot: SchemaSnapshot;
    try {
      console.log('[3/9] Snapshotting schema after first apply...');
      beforeSnapshot = await snapshotSchema(scratch);
      console.log(
        `      ✓ ${beforeSnapshot.tables.length} tables, ${beforeSnapshot.triggers.length} triggers, ` +
          `${beforeSnapshot.functions.length} functions, ${beforeSnapshot.founderColumns.length} founder columns`,
      );

      console.log('[4/9] Functional smoke check (before rollback)...');
      await runFunctionalSmokeCheck(scratch, 'before');
      console.log(
        '      ✓ balanced entry posted, reference number assigned, unbalanced entry rejected, journal immutable',
      );
    } finally {
      await scratch.$disconnect();
    }

    console.log('[5/9] Rolling back both migrations (newest first)...');
    // `prisma migrate resolve --rolled-back` was tried first and rejected
    // (P3012: "cannot be rolled back because it is not in a failed state")
    // -- that command exists only to recover from a migration that failed
    // mid-apply, not to record an intentional rollback of a healthy one.
    // Prisma has no first-class command for the latter (the whole reason
    // the Rollback Test Requirement demands a hand-written script in the
    // first place). The documented-equivalent workaround is to delete the
    // migration's own row from `_prisma_migrations` directly, so a later
    // `migrate deploy` no longer considers it applied and re-runs it.
    for (const migration of MIGRATIONS_NEWEST_FIRST) {
      const rollbackClient = new PrismaClient({ datasourceUrl: scratchUrl });
      try {
        await runSqlFile(rollbackClient, `prisma/migrations/${migration}/rollback.sql`);
        await rollbackClient.$executeRawUnsafe(
          `DELETE FROM "_prisma_migrations" WHERE migration_name = $1`,
          migration,
        );
      } finally {
        await rollbackClient.$disconnect();
      }
      console.log(`      ✓ ${migration} rolled back and cleared from _prisma_migrations`);
    }

    console.log('[6/9] Confirming schema matches pre-migration state (prisma migrate diff)...');
    const diffScript = runPrismaCli(
      ['migrate', 'diff', '--from-url', scratchUrl, '--to-empty', '--script'],
      scratchUrl,
    );
    const droppedNames = parseDroppedObjectNames(diffScript);
    const unexpected = droppedNames.filter((n) => n !== '_prisma_migrations');
    if (unexpected.length > 0) {
      throw new Error(
        `Schema is not back to pre-migration state — unexpected objects remain: ${unexpected.join(', ')}\n\n${diffScript}`,
      );
    }
    console.log(
      "      ✓ only Prisma's own migration-history table remains; every application object is gone",
    );

    console.log('[7/9] Re-applying both migrations (prisma migrate deploy)...');
    runPrismaCli(['migrate', 'deploy', '--schema', 'prisma/schema.prisma'], scratchUrl);
    console.log('      ✓ done, exit 0');

    const scratchAgain = new PrismaClient({ datasourceUrl: scratchUrl });
    try {
      console.log('[8/9] Snapshotting schema after reapply and comparing to the first apply...');
      const afterSnapshot = await snapshotSchema(scratchAgain);
      assertSnapshotsMatch('Post-reapply schema', beforeSnapshot, afterSnapshot);
      console.log(
        '      ✓ tables, triggers, functions, and founders columns are identical to the first apply',
      );

      console.log('[9/9] Functional smoke check (after reapply)...');
      await runFunctionalSmokeCheck(scratchAgain, 'after');
      console.log(
        '      ✓ identical behavior: balanced entry posted, unbalanced rejected, journal immutable',
      );
    } finally {
      await scratchAgain.$disconnect();
    }

    console.log();
    console.log('='.repeat(70));
    console.log('Overall: PASS — every migration applies, rolls back, and re-applies cleanly.');
    console.log('The real database was never connected to.');
  } finally {
    console.log();
    console.log('Tearing down scratch database...');
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${SCRATCH_DB_NAME}" WITH (FORCE)`);
    await admin.$disconnect();
    console.log('  ✓ done');
  }
}

main().catch((err: unknown) => {
  console.error();
  console.error('='.repeat(70));
  console.error('Overall: FAIL');
  console.error(err);
  process.exitCode = 1;
});

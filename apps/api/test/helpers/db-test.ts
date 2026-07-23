import { Prisma, type JournalEntryType, type PrismaClient } from '@prisma/client';
import { prisma } from '../../src/lib/prisma.js';
import { generateId } from '../../src/lib/id.js';

/**
 * Shared harness for every test that needs a REAL, live PostgreSQL
 * database (trigger tests, ledger-invariant tests, scenario tests, stress
 * tests). Deliberately separate from test/setup.ts, which exists so
 * DB-independent tests (health.test.ts, id.test.ts) never need a database
 * at all.
 *
 * Test isolation strategy: every test runs inside a Postgres transaction
 * that is ALWAYS rolled back at the end, win or lose (withRollback below).
 * This is a TEST-ONLY mechanism — it is not how the application ever
 * "undoes" a posted journal entry; that is the entirely separate,
 * production REVERSAL mechanism (BR-02), which never rolls back a
 * committed transaction. Using rollback for test cleanup also sidesteps a
 * real constraint: journal_entries/journal_lines are immutable (Trigger
 * 5) — a normal DELETE-based test-cleanup pattern would be blocked by the
 * very trigger being tested. A transaction that never commits never
 * triggers immutability's protection in the first place.
 */

// NOTE: the real apps/api/.env DATABASE_URL (when present) is loaded by
// test/setup.ts, which Vitest always evaluates before this or any other
// test file's imports run — loading it here instead would be too late,
// since `prisma` above is already constructed by the time this module's
// own top-level statements execute (ES module imports evaluate first).

export { prisma };

/**
 * The only reliable way to know whether a live database is actually
 * reachable is to ask it — matches this project's standing rule of
 * verifying rather than assuming. Every DB-dependent test file gates its
 * `describe` block on this.
 */
export async function isLiveDatabaseAvailable(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

/**
 * Runs `fn` inside a SERIALIZABLE transaction (matching the production
 * concurrency requirement, Development Specification §2.2) and always
 * rolls it back afterward. `fn`'s return value (or thrown error) is
 * propagated to the caller normally — assertions about "what the trigger
 * did" must be made INSIDE `fn`, using the transactional client `tx`,
 * before the rollback erases it.
 */
export async function withRollback<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: { timeoutMs?: number },
): Promise<T> {
  const ROLLBACK_MARKER = '__TEST_ROLLBACK__';
  let outcome: { ok: true; value: T } | { ok: false; error: unknown } | undefined;

  try {
    await prisma.$transaction(
      async (tx) => {
        try {
          const value = await fn(tx);
          outcome = { ok: true, value };
        } catch (error) {
          outcome = { ok: false, error };
        }
        throw new Error(ROLLBACK_MARKER);
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        ...(options?.timeoutMs !== undefined ? { timeout: options.timeoutMs } : {}),
      },
    );
  } catch (txError) {
    if (!(txError instanceof Error) || txError.message !== ROLLBACK_MARKER) {
      throw txError;
    }
  }

  if (!outcome) {
    throw new Error('withRollback: transaction never ran its callback');
  }
  if (outcome.ok) return outcome.value;
  throw outcome.error;
}

/**
 * Forces Postgres to evaluate DEFERRED constraint triggers (Trigger 1
 * Journal Balance, Trigger 4 Atomic Reversal) immediately, without
 * requiring a real COMMIT — necessary because withRollback's transaction
 * never commits, and a deferred trigger only fires at commit time by
 * default. Reset back to DEFERRED afterward isn't necessary since the
 * transaction is about to be rolled back regardless.
 */
export async function checkDeferredConstraintsNow(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
}

/**
 * TEST-ONLY. Disables every trigger (including the internal ones Postgres
 * uses to enforce foreign keys) for the remainder of the current
 * transaction, via `SET LOCAL session_replication_role = replica` — a
 * standard Postgres bulk-load technique, scoped to this transaction only
 * (LOCAL), so it can never leak into another test or a real connection.
 *
 * Used exclusively by the Financial Invariant Test Suite to construct the
 * exact failure states the Ledger Verification Engine exists to catch —
 * "a bug in a trigger, a manual intervention, or a future migration
 * mistake" (ledger-verification.ts's own header). Those states are, by
 * design, impossible to write through the normal insert helpers above;
 * this is what makes them reachable for a test. Never call this outside
 * test/ — there is no legitimate production use.
 */
export async function bypassTriggersForTest(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
}

// ── Seeded baseline data lookups ─────────────────────────────────────────

export interface SeededFounders {
  maruf: { id: string; name: string };
  mohiuddin: { id: string; name: string };
  all: { id: string; name: string }[];
}

/** Looks up the two seeded founders (Architecture SEC-01) — never creates
 * them; tests must run against an already-seeded database. */
export async function getSeededFounders(
  client: PrismaClient | Prisma.TransactionClient,
): Promise<SeededFounders> {
  const founders = await client.founder.findMany({ orderBy: { name: 'asc' } });
  if (founders.length !== 2) {
    throw new Error(
      `Expected exactly 2 seeded founders (Architecture SEC-01); found ${founders.length}. ` +
        'Run `npm run prisma:seed` against the test database first.',
    );
  }
  const maruf = founders.find((f) => f.name === 'Abul Bashar Maruf');
  const mohiuddin = founders.find((f) => f.name === 'Mohiuddin R');
  if (!maruf || !mohiuddin) {
    throw new Error('Seeded founders do not match the expected names — check prisma/seed.ts.');
  }
  return { maruf, mohiuddin, all: founders };
}

/** Looks up a seeded Chart of Accounts row by its code (e.g. "1100", "3100"). */
export async function getSeededAccount(
  client: PrismaClient | Prisma.TransactionClient,
  code: string,
) {
  return client.account.findUniqueOrThrow({ where: { code } });
}

/** Convenience: the Capital and Profit Share account ids for one founder. */
export async function getFounderEquityAccounts(
  client: PrismaClient | Prisma.TransactionClient,
  founderId: string,
) {
  const capital = await client.account.findFirstOrThrow({
    where: { founderId, equitySubtype: 'CAPITAL' },
  });
  const profitShare = await client.account.findFirstOrThrow({
    where: { founderId, equitySubtype: 'PROFIT_SHARE' },
  });
  return { capital, profitShare };
}

// ── Money accounts are never seeded (real bank names are founder-
//    provided) — every test that needs one creates its own, inside the
//    rollback transaction. ───────────────────────────────────────────────

export async function createTestMoneyAccount(
  tx: Prisma.TransactionClient,
  opts: { type?: 'BANK' | 'WALLET' | 'CASH'; name?: string } = {},
) {
  return tx.moneyAccount.create({
    data: { id: generateId(), type: opts.type ?? 'BANK', name: opts.name ?? 'Test Bank Account' },
  });
}

// ── Low-level journal posting — deliberately raw and minimal, for trigger
//    tests that want precise control over exactly what gets inserted.
//    Scenario tests use the higher-level, business-rule-aware helpers in
//    test/scenarios/scenario-helpers.ts instead. ─────────────────────────

export async function insertJournalEntry(
  client: Prisma.TransactionClient,
  params: {
    entryType: JournalEntryType;
    entryDate?: Date;
    createdByFounderId: string;
    reason?: string;
    reversalOfEntryId?: string;
    sourceEntryId?: string;
  },
) {
  return client.journalEntry.create({
    data: {
      id: generateId(),
      entryType: params.entryType,
      entryDate: params.entryDate ?? new Date(),
      createdByFounderId: params.createdByFounderId,
      reason: params.reason,
      reversalOfEntryId: params.reversalOfEntryId,
      sourceEntryId: params.sourceEntryId,
    },
  });
}

export async function insertJournalLine(
  client: Prisma.TransactionClient,
  params: {
    journalEntryId: string;
    accountId: string;
    debit?: string | number;
    credit?: string | number;
    moneyAccountId?: string;
    founderId?: string;
  },
) {
  return client.journalLine.create({
    data: {
      id: generateId(),
      journalEntryId: params.journalEntryId,
      accountId: params.accountId,
      debit: params.debit ?? 0,
      credit: params.credit ?? 0,
      moneyAccountId: params.moneyAccountId,
      founderId: params.founderId,
    },
  });
}

// ── Client Due (Architecture §14.1) — clients/invoices are never seeded
//    (real client names are founder-provided), same convention as Money
//    Accounts above: every test that needs one creates its own, inside
//    the rollback transaction. ────────────────────────────────────────

export async function createTestClient(tx: Prisma.TransactionClient, opts: { name?: string } = {}) {
  return tx.client.create({
    data: { id: generateId(), name: opts.name ?? 'Test Client' },
  });
}

/** Low-level, minimal-field invoice insert — for trigger tests that want
 * precise control over exactly what gets inserted (mirrors
 * insertJournalEntry above). Service-level tests use InvoiceService
 * instead. */
export async function insertInvoice(
  client: Prisma.TransactionClient,
  params: {
    clientId: string;
    revenueAccountId: string;
    createdByFounderId: string;
    issueDate?: Date;
    dueDate?: Date;
    subtotal?: string | number;
  },
) {
  const issueDate = params.issueDate ?? new Date();
  const dueDate = params.dueDate ?? new Date(issueDate.getTime() + 15 * 24 * 60 * 60 * 1000);
  return client.invoice.create({
    data: {
      id: generateId(),
      clientId: params.clientId,
      revenueAccountId: params.revenueAccountId,
      createdByFounderId: params.createdByFounderId,
      issueDate,
      dueDate,
      subtotal: params.subtotal ?? '1000.00',
    },
  });
}

// ── Vendor Due (Architecture §14.2) — vendors/bills are never seeded
//    (real vendor names are founder-provided), same convention as
//    Clients/Invoices above. ──────────────────────────────────────────

export async function createTestVendor(tx: Prisma.TransactionClient, opts: { name?: string } = {}) {
  return tx.vendor.create({
    data: { id: generateId(), name: opts.name ?? 'Test Vendor' },
  });
}

/** Low-level, minimal-field bill insert — for trigger tests that want
 * precise control over exactly what gets inserted (mirrors
 * insertInvoice above). Service-level tests use VendorDueService
 * instead. Bill.dueDate is always caller-supplied here, never defaulted
 * to an offset from billDate — unlike Invoice, a Bill has no BR-10-style
 * fixed term (founder decision 2026-07-23). */
export async function insertBill(
  client: Prisma.TransactionClient,
  params: {
    vendorId: string;
    categoryAccountId: string;
    createdByFounderId: string;
    billDate?: Date;
    dueDate: Date;
    subtotal?: string | number;
    vendorReferenceNumber?: string;
  },
) {
  return client.bill.create({
    data: {
      id: generateId(),
      vendorId: params.vendorId,
      categoryAccountId: params.categoryAccountId,
      createdByFounderId: params.createdByFounderId,
      billDate: params.billDate ?? new Date(),
      dueDate: params.dueDate,
      subtotal: params.subtotal ?? '1000.00',
      vendorReferenceNumber: params.vendorReferenceNumber,
    },
  });
}

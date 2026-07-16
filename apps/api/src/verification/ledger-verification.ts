import { Prisma } from '@prisma/client';
import { computeFounderEquity, computeMoneyAccountBalance } from './balance-utils.js';
import type { CheckResult, CheckStatus, VerificationReport } from './types.js';
import { summarize } from './types.js';

/**
 * The Ledger Verification Engine — eight independent checks, each its own
 * function, each returning one CheckResult. This is defense-in-depth: the
 * six database triggers (prisma/triggers.sql) are supposed to make several
 * of these violations impossible to write in the first place. This engine
 * doesn't trust that — it re-verifies from the data itself, so a bug in a
 * trigger, a manual intervention, or a future migration mistake would be
 * caught here even if the write-time defenses somehow failed.
 *
 * Typed against Prisma.TransactionClient (see balance-utils.ts's header)
 * so the Financial Invariant Test Suite can run this same engine inside a
 * not-yet-committed test transaction against deliberately-corrupted data.
 */

type QueryClient = Prisma.TransactionClient;

async function timed(fn: () => Promise<Omit<CheckResult, 'durationMs'>>): Promise<CheckResult> {
  const start = performance.now();
  const result = await fn();
  return { ...result, durationMs: performance.now() - start };
}

// ── 1. Every Journal Entry is balanced ──────────────────────────────────
// Trigger 1 (BR-01) enforces this at commit time for every entry going
// forward. This check re-derives it independently for every entry that
// currently exists, in one query, rather than trusting the trigger ran.
async function checkJournalEntriesBalanced(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const unbalanced = await prisma.$queryRaw<
      {
        id: string;
        reference_number: string;
        total_debit: Prisma.Decimal;
        total_credit: Prisma.Decimal;
      }[]
    >`
      SELECT je.id, je.reference_number,
             COALESCE(SUM(jl.debit), 0)::numeric(18,2) AS total_debit,
             COALESCE(SUM(jl.credit), 0)::numeric(18,2) AS total_credit
      FROM journal_entries je
      LEFT JOIN journal_lines jl ON jl.journal_entry_id = je.id
      GROUP BY je.id, je.reference_number
      HAVING COALESCE(SUM(jl.debit), 0) <> COALESCE(SUM(jl.credit), 0)
    `;

    if (unbalanced.length > 0) {
      return {
        id: 'journal-entries-balanced',
        name: 'Every Journal Entry is balanced (BR-01)',
        status: 'FAIL',
        message: `${unbalanced.length} journal entr${unbalanced.length === 1 ? 'y is' : 'ies are'} unbalanced — Trigger 1 should make this impossible; this is a serious finding.`,
        details: unbalanced,
      };
    }
    return {
      id: 'journal-entries-balanced',
      name: 'Every Journal Entry is balanced (BR-01)',
      status: 'PASS',
      message: 'All journal entries have equal total debits and credits.',
    };
  });
}

// ── 2. Every Journal Line belongs to a valid Journal Entry ──────────────
async function checkNoOrphanJournalLines(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const orphans = await prisma.$queryRaw<{ id: string }[]>`
      SELECT jl.id FROM journal_lines jl
      LEFT JOIN journal_entries je ON je.id = jl.journal_entry_id
      WHERE je.id IS NULL
    `;
    if (orphans.length > 0) {
      return {
        id: 'no-orphan-journal-lines',
        name: 'Every Journal Line belongs to a valid Journal Entry',
        status: 'FAIL',
        message: `${orphans.length} journal line(s) reference a journal entry that does not exist.`,
        details: orphans,
      };
    }
    return {
      id: 'no-orphan-journal-lines',
      name: 'Every Journal Line belongs to a valid Journal Entry',
      status: 'PASS',
      message: 'Every journal line resolves to a real journal entry.',
    };
  });
}

// ── 3 & 4. No orphan records / every UUID reference is valid ────────────
// Every foreign key across the schema, checked explicitly rather than
// trusted to the FK constraints alone (the constraints prevent NEW
// orphans; this proves none exist, including any that might predate a
// constraint or survive a manual intervention).
async function checkNoOrphanReferences(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const findings: { relation: string; orphanCount: number }[] = [];

    const checks: { relation: string; query: Promise<{ id: string }[]> }[] = [
      {
        relation: 'journal_lines.account_id -> accounts.id',
        query: prisma.$queryRaw`
          SELECT jl.id FROM journal_lines jl
          LEFT JOIN accounts a ON a.id = jl.account_id
          WHERE a.id IS NULL
        `,
      },
      {
        relation: 'journal_lines.money_account_id -> money_accounts.id',
        query: prisma.$queryRaw`
          SELECT jl.id FROM journal_lines jl
          LEFT JOIN money_accounts ma ON ma.id = jl.money_account_id
          WHERE jl.money_account_id IS NOT NULL AND ma.id IS NULL
        `,
      },
      {
        relation: 'journal_lines.founder_id -> founders.id',
        query: prisma.$queryRaw`
          SELECT jl.id FROM journal_lines jl
          LEFT JOIN founders f ON f.id = jl.founder_id
          WHERE jl.founder_id IS NOT NULL AND f.id IS NULL
        `,
      },
      {
        relation: 'journal_entries.created_by_founder_id -> founders.id',
        query: prisma.$queryRaw`
          SELECT je.id FROM journal_entries je
          LEFT JOIN founders f ON f.id = je.created_by_founder_id
          WHERE f.id IS NULL
        `,
      },
      {
        relation: 'journal_entries.reversal_of_entry_id -> journal_entries.id',
        query: prisma.$queryRaw`
          SELECT je.id FROM journal_entries je
          LEFT JOIN journal_entries orig ON orig.id = je.reversal_of_entry_id
          WHERE je.reversal_of_entry_id IS NOT NULL AND orig.id IS NULL
        `,
      },
      {
        relation: 'journal_entries.source_entry_id -> journal_entries.id',
        query: prisma.$queryRaw`
          SELECT je.id FROM journal_entries je
          LEFT JOIN journal_entries src ON src.id = je.source_entry_id
          WHERE je.source_entry_id IS NOT NULL AND src.id IS NULL
        `,
      },
      {
        relation: 'accounts.founder_id -> founders.id',
        query: prisma.$queryRaw`
          SELECT a.id FROM accounts a
          LEFT JOIN founders f ON f.id = a.founder_id
          WHERE a.founder_id IS NOT NULL AND f.id IS NULL
        `,
      },
    ];

    for (const c of checks) {
      const rows = await c.query;
      if (rows.length > 0) findings.push({ relation: c.relation, orphanCount: rows.length });
    }

    if (findings.length > 0) {
      return {
        id: 'no-orphan-references',
        name: 'No orphan records exist / every UUID reference is valid',
        status: 'FAIL',
        message: `${findings.length} relation(s) have dangling references.`,
        details: findings,
      };
    }
    return {
      id: 'no-orphan-references',
      name: 'No orphan records exist / every UUID reference is valid',
      status: 'PASS',
      message: 'Every foreign key across the schema resolves to a real row.',
    };
  });
}

// ── 5. Every Journal Entry has a valid reference number ─────────────────
async function checkReferenceNumbers(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const malformed = await prisma.$queryRaw<{ id: string; reference_number: string }[]>`
      SELECT id, reference_number FROM journal_entries
      WHERE reference_number !~ '^JE-[0-9]{4}-[0-9]{6}$'
    `;
    const duplicates = await prisma.$queryRaw<{ reference_number: string; count: bigint }[]>`
      SELECT reference_number, COUNT(*) AS count FROM journal_entries
      GROUP BY reference_number HAVING COUNT(*) > 1
    `;

    if (malformed.length > 0 || duplicates.length > 0) {
      return {
        id: 'reference-numbers-valid',
        name: 'Every Journal Entry has a valid, unique reference number',
        status: 'FAIL',
        message: `${malformed.length} malformed, ${duplicates.length} duplicated reference number(s) — Trigger 6 and the unique constraint should make this impossible.`,
        details: { malformed, duplicates },
      };
    }
    return {
      id: 'reference-numbers-valid',
      name: 'Every Journal Entry has a valid, unique reference number',
      status: 'PASS',
      message: 'Every reference number matches JE-YYYY-NNNNNN and is unique.',
    };
  });
}

// ── 6. Every Money Account balance equals the sum of its Journal Lines ──
// There is no cached balance column (Architecture §2.2/§31) — the
// "journal-derived balance" IS the only balance. What this check actually
// proves is that two independent computation paths (Prisma's aggregate API
// and a raw SQL SUM) agree, catching a bug in either code path before it
// could ever be trusted by a report or a screen.
async function checkMoneyAccountBalancesConsistent(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const accounts = await prisma.moneyAccount.findMany({ where: { archivedAt: null } });
    const inconsistent: {
      moneyAccountId: string;
      name: string;
      viaAggregate: string;
      viaRawSql: string;
    }[] = [];

    for (const acc of accounts) {
      const balance = await computeMoneyAccountBalance(prisma, acc.id);
      if (!balance.consistent) {
        inconsistent.push({
          moneyAccountId: acc.id,
          name: acc.name,
          viaAggregate: balance.viaAggregate.toString(),
          viaRawSql: balance.viaRawSql.toString(),
        });
      }
    }

    if (inconsistent.length > 0) {
      return {
        id: 'money-account-balances-consistent',
        name: 'Every Money Account balance equals the sum of its Journal Lines',
        status: 'FAIL',
        message: `${inconsistent.length} money account(s) show disagreeing balances between computation methods.`,
        details: inconsistent,
      };
    }
    return {
      id: 'money-account-balances-consistent',
      name: 'Every Money Account balance equals the sum of its Journal Lines',
      status: accounts.length === 0 ? 'WARNING' : 'PASS',
      message:
        accounts.length === 0
          ? 'No Money Accounts are configured yet — nothing to verify.'
          : `${accounts.length} money account(s) verified consistent across two independent computations.`,
    };
  });
}

// ── 7. Every Founder Equity balance equals the journal-derived balance ──
async function checkFounderEquityConsistent(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const founders = await prisma.founder.findMany();
    if (founders.length !== 2) {
      return {
        id: 'founder-equity-consistent',
        name: 'Every Founder Equity balance equals the journal-derived balance',
        status: 'FAIL',
        message: `Expected exactly 2 founders (Architecture SEC-01); found ${founders.length}.`,
        details: founders.map((f) => f.name),
      };
    }

    const inconsistent: { founderName: string; issue: string }[] = [];
    for (const f of founders) {
      const equity = await computeFounderEquity(prisma, f.id);
      if (!equity.capital.consistent) {
        inconsistent.push({
          founderName: f.name,
          issue: `Capital: aggregate ${equity.capital.viaAggregate.toString()} != raw SQL ${equity.capital.viaRawSql.toString()}`,
        });
      }
      if (!equity.profitShare.consistent) {
        inconsistent.push({
          founderName: f.name,
          issue: `Profit Share: aggregate ${equity.profitShare.viaAggregate.toString()} != raw SQL ${equity.profitShare.viaRawSql.toString()}`,
        });
      }
    }

    if (inconsistent.length > 0) {
      return {
        id: 'founder-equity-consistent',
        name: 'Every Founder Equity balance equals the journal-derived balance',
        status: 'FAIL',
        message: `${inconsistent.length} inconsistency(ies) found in founder equity computation.`,
        details: inconsistent,
      };
    }
    return {
      id: 'founder-equity-consistent',
      name: 'Every Founder Equity balance equals the journal-derived balance',
      status: 'PASS',
      message:
        "Both founders' Capital and Profit Share balances are consistent across computation methods.",
    };
  });
}

// ── 8. No negative cash unless explicitly allowed by policy ─────────────
// Trigger 3 (BR-19) should make a negative Money Location balance
// impossible to write. This independently re-derives every balance and
// checks the floor directly. "Unless explicitly allowed by policy" has no
// applicable policy yet in Phase 1A (overdraft support is Future Version,
// Architecture §30) — so today this check has no exception case, and that
// absence is itself asserted, not silently assumed.
async function checkNoNegativeCash(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const overdraftPolicy = await prisma.policy.findUnique({
      where: { key: 'overdraft_allowed' },
    });
    const overdraftAllowed = overdraftPolicy?.value === true;

    const accounts = await prisma.moneyAccount.findMany({ where: { archivedAt: null } });
    const negative: { moneyAccountId: string; name: string; balance: string }[] = [];

    for (const acc of accounts) {
      const balance = await computeMoneyAccountBalance(prisma, acc.id);
      if (balance.value.isNegative()) {
        negative.push({
          moneyAccountId: acc.id,
          name: acc.name,
          balance: balance.value.toString(),
        });
      }
    }

    if (negative.length > 0 && !overdraftAllowed) {
      return {
        id: 'no-negative-cash',
        name: 'No negative cash unless explicitly allowed by policy',
        status: 'FAIL',
        message: `${negative.length} money account(s) are negative and no overdraft policy permits it — Trigger 3 should make this impossible.`,
        details: negative,
      };
    }
    if (negative.length > 0 && overdraftAllowed) {
      return {
        id: 'no-negative-cash',
        name: 'No negative cash unless explicitly allowed by policy',
        status: 'WARNING',
        message: `${negative.length} money account(s) are negative, but the overdraft_allowed policy permits it.`,
        details: negative,
      };
    }
    return {
      id: 'no-negative-cash',
      name: 'No negative cash unless explicitly allowed by policy',
      status: 'PASS',
      message: 'No money account is negative.',
    };
  });
}

export async function runLedgerVerification(prisma: QueryClient): Promise<VerificationReport> {
  const start = performance.now();
  const checks: CheckResult[] = await Promise.all([
    checkJournalEntriesBalanced(prisma),
    checkNoOrphanJournalLines(prisma),
    checkNoOrphanReferences(prisma),
    checkReferenceNumbers(prisma),
    checkMoneyAccountBalancesConsistent(prisma),
    checkFounderEquityConsistent(prisma),
    checkNoNegativeCash(prisma),
  ]);
  return summarize(checks, performance.now() - start);
}

export type { CheckResult, CheckStatus, VerificationReport };

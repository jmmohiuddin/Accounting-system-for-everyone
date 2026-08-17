import { Prisma, type FiscalPeriod, type JournalEntryType } from '@prisma/client';
import {
  createTestMoneyAccount,
  getSeededAccount,
  getSeededFounders,
  insertJournalEntry,
  insertJournalLine,
} from '../../helpers/db-test.js';
import type { CloseServiceImpl } from '../../../src/services/close-service/close.service.js';
import { createMonthlyPeriod, utcDate } from './close-fixture.js';

/**
 * The September 2026 fixture ledger that scenario S-15 and the INV-09 /
 * INV-15 invariant suite both close.
 *
 * Shared rather than duplicated on purpose: the invariant tests
 * MANUFACTURE corrupt states on top of a correctly closed period, so the
 * "correct" half has to be the same ledger the scenario test proves
 * correct — otherwise a change to one could quietly make the other stop
 * testing what it claims to.
 *
 * Hand-computed position for September (see s15-period-close.test.ts's
 * header for the full working):
 *   net revenue    375,000.00   (4100 300,000 + 4200 100,000 − 4910 25,000)
 *   total expense  225,000.00   (5100 150,000 + 6100 45,000 + 6300 30,000)
 *   NET INCOME     150,000.00
 *   distributions   40,000.00   (3110, withdrawn in September)
 *   ΔRE            110,000.00   = 150,000.00 − 40,000.00   (INV-09)
 */

export const SEPTEMBER_START = utcDate('2026-09-01');
export const SEPTEMBER_END = utcDate('2026-09-30');
export const IN_SEPTEMBER = utcDate('2026-09-15');
/** Before September but inside the seeded statutory year — seeds the
 * Profit Share balance the September withdrawal draws against, since
 * Trigger 3 (WD-02) refuses a PROFIT_WITHDRAWAL that would take Profit
 * Share below zero. */
export const BEFORE_SEPTEMBER = utcDate('2026-07-01');

interface PostedLine {
  code: string;
  debit?: string;
  credit?: string;
  founderId?: string;
}

/** Raw, trigger-exercising inserts — the established Scenario Test Library
 * convention (test/scenarios/scenario-helpers.ts). Deliberately NOT the
 * production Transaction Engine: the point is to set up an exact ledger
 * position, not to re-test the posting services. */
export async function post(
  tx: Prisma.TransactionClient,
  opts: {
    entryType: JournalEntryType;
    entryDate: Date;
    founderId: string;
    reason: string;
    moneyAccountId?: string;
    moneyLines?: { code: string; debit?: string; credit?: string }[];
    lines: PostedLine[];
  },
) {
  const entry = await insertJournalEntry(tx, {
    entryType: opts.entryType,
    entryDate: opts.entryDate,
    createdByFounderId: opts.founderId,
    reason: opts.reason,
  });
  for (const line of opts.lines) {
    const account = await getSeededAccount(tx, line.code);
    await insertJournalLine(tx, {
      journalEntryId: entry.id,
      accountId: account.id,
      debit: line.debit ?? 0,
      credit: line.credit ?? 0,
      founderId: line.founderId,
    });
  }
  for (const line of opts.moneyLines ?? []) {
    const account = await getSeededAccount(tx, line.code);
    await insertJournalLine(tx, {
      journalEntryId: entry.id,
      accountId: account.id,
      debit: line.debit ?? 0,
      credit: line.credit ?? 0,
      moneyAccountId: opts.moneyAccountId,
    });
  }
  return entry;
}

/**
 * Movement over September in the account's own normal direction, computed
 * with raw SQL — deliberately not through Balance Engine or Close Service,
 * so an assertion cannot pass because the thing under test agreed with
 * itself.
 */
export async function septemberMovement(
  tx: Prisma.TransactionClient,
  code: string,
): Promise<Prisma.Decimal> {
  const rows = await tx.$queryRaw<{ movement: Prisma.Decimal }[]>`
    SELECT COALESCE(
             CASE WHEN a.type::text IN ('ASSET', 'EXPENSE')
                  THEN SUM(jl.debit) - SUM(jl.credit)
                  ELSE SUM(jl.credit) - SUM(jl.debit)
             END, 0)::numeric(18,2) AS movement
      FROM accounts a
      LEFT JOIN journal_lines jl ON jl.account_id = a.id
      LEFT JOIN journal_entries je
             ON je.id = jl.journal_entry_id
            AND je.entry_date >= ${SEPTEMBER_START}::date
            AND je.entry_date <= ${SEPTEMBER_END}::date
     WHERE a.code = ${code}
       AND (je.id IS NOT NULL OR jl.id IS NULL)
     GROUP BY a.id, a.type
  `;
  return rows[0]?.movement ?? new Prisma.Decimal(0);
}

export async function seedSeptemberLedger(tx: Prisma.TransactionClient): Promise<{
  period: FiscalPeriod;
  moneyAccountId: string;
  marufId: string;
  mohiuddinId: string;
}> {
  const { maruf, mohiuddin } = await getSeededFounders(tx);
  const bank = await createTestMoneyAccount(tx, { name: 'S-15 Bank' });
  const period = await createMonthlyPeriod(tx, SEPTEMBER_START, SEPTEMBER_END);

  await post(tx, {
    entryType: 'OPENING_BALANCE',
    entryDate: BEFORE_SEPTEMBER,
    founderId: maruf.id,
    reason: 'Opening profit share',
    moneyAccountId: bank.id,
    moneyLines: [{ code: '1100', debit: '60000.00' }],
    lines: [{ code: '3110', credit: '60000.00', founderId: maruf.id }],
  });

  await post(tx, {
    entryType: 'CAPITAL_CONTRIBUTION',
    entryDate: IN_SEPTEMBER,
    founderId: maruf.id,
    reason: 'Capital contribution',
    moneyAccountId: bank.id,
    moneyLines: [{ code: '1100', debit: '500000.00' }],
    lines: [{ code: '3100', credit: '500000.00', founderId: maruf.id }],
  });

  await post(tx, {
    entryType: 'REVENUE',
    entryDate: IN_SEPTEMBER,
    founderId: maruf.id,
    reason: 'Project revenue',
    moneyAccountId: bank.id,
    moneyLines: [{ code: '1100', debit: '300000.00' }],
    lines: [{ code: '4100', credit: '300000.00' }],
  });
  await post(tx, {
    entryType: 'REVENUE',
    entryDate: IN_SEPTEMBER,
    founderId: maruf.id,
    reason: 'Time and materials revenue',
    moneyAccountId: bank.id,
    moneyLines: [{ code: '1100', debit: '100000.00' }],
    lines: [{ code: '4200', credit: '100000.00' }],
  });
  // Contra-revenue: REVENUE-typed, DEBIT balance. Closing it must produce a
  // CREDIT — the case a naive "debit every revenue account" gets backwards.
  await post(tx, {
    entryType: 'REVENUE',
    entryDate: IN_SEPTEMBER,
    founderId: maruf.id,
    reason: 'Sales return',
    moneyAccountId: bank.id,
    moneyLines: [{ code: '1100', credit: '25000.00' }],
    lines: [{ code: '4910', debit: '25000.00' }],
  });

  for (const [code, amount, reason] of [
    ['5100', '150000.00', 'Salaries'],
    ['6100', '45000.00', 'Facilities'],
    ['6300', '30000.00', 'Marketing'],
  ] as const) {
    await post(tx, {
      entryType: 'EXPENSE',
      entryDate: IN_SEPTEMBER,
      founderId: maruf.id,
      reason,
      moneyAccountId: bank.id,
      moneyLines: [{ code: '1100', credit: amount }],
      lines: [{ code, debit: amount }],
    });
  }

  // The distribution — the reason INV-09's direction is genuinely tested.
  await post(tx, {
    entryType: 'PROFIT_WITHDRAWAL',
    entryDate: IN_SEPTEMBER,
    founderId: maruf.id,
    reason: 'Profit withdrawal',
    moneyAccountId: bank.id,
    moneyLines: [{ code: '1100', credit: '40000.00' }],
    lines: [{ code: '3110', debit: '40000.00', founderId: maruf.id }],
  });

  return { period, moneyAccountId: bank.id, marufId: maruf.id, mohiuddinId: mohiuddin.id };
}

/** Walks the checklist to the point where the closing entries can post: the
 * two review steps are completed, and reconciliation is SKIPPED with a
 * reason (no bank statement was imported in this fixture, and pretending
 * otherwise would be the exact dishonesty the checklist design rejects). */
export async function settleReviewSteps(
  close: CloseServiceImpl,
  periodId: string,
  founderId: string,
): Promise<void> {
  await close.skipChecklistItem(
    periodId,
    'RECONCILE_MONEY_LOCATIONS',
    founderId,
    'No bank statement imported for this scenario',
  );
  await close.completeChecklistItem(periodId, 'REVIEW_ADJUSTED_TRIAL_BALANCE', founderId);
  await close.completeChecklistItem(periodId, 'REVIEW_STATEMENTS', founderId);
}

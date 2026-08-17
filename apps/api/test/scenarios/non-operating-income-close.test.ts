import { describe, expect, it } from 'vitest';
import type { Prisma } from '@prisma/client';
import { eventBus } from '../../src/events/event-bus.js';
import { BalanceEngineImpl } from '../../src/services/balance-engine/balance-engine.service.js';
import { ReportServiceImpl } from '../../src/services/report-service/report.service.js';
import { isLiveDatabaseAvailable, withRollback } from '../helpers/db-test.js';
import { txRepositories } from '../helpers/tx-repositories.js';
import { makeCloseService } from '../services/close-service/close-fixture.js';
import {
  BEFORE_SEPTEMBER,
  IN_SEPTEMBER,
  SEPTEMBER_END,
  SEPTEMBER_START,
  post,
  seedSeptemberLedger,
  septemberMovement,
  settleReviewSteps,
} from '../services/close-service/september-ledger.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * THE INCOME STATEMENT AND THE CLOSE MUST DESCRIBE THE SAME SET OF
 * ACCOUNTS (TRD §4.3).
 *
 * ── Why this file exists ────────────────────────────────────────────────
 *
 * Net income is computed in three independent places, and all three have to
 * be answering the same question:
 *
 *   1. `buildIncomeStatement` — the number the founder READS.
 *   2. the period close — the number retained earnings MOVES BY.
 *   3. INV-09 in the Ledger Verification Engine — the number that says the
 *      first two agree.
 *
 * The chart used to carry a sixth account type, `OTHER`, for gains and
 * non-operating income (7100 Gain on Asset Disposal, 7200 Other Income,
 * 7300 Interest Income) and for the P&L clearing account (3900). The
 * Income Statement counted `OTHER` in net income; the close swept only
 * `REVENUE` and `EXPENSE`; INV-09 re-derived net income the close's way.
 *
 * The accounting consequence of that disagreement is not a display bug. It
 * is:
 *
 *   - a published Income Statement showing a profit that equity never
 *     received;
 *   - retained earnings understated by the gain, permanently, because the
 *     stranded balance rides forward into the next year and compounds;
 *   - INV-09 PASSING while it happens, because it shared the close's wrong
 *     definition rather than the statement's;
 *   - INV-15 never noticing, because the account it should have swept was
 *     outside the set it sweeps.
 *
 * Which is to say: the books would have been wrong, and every check the
 * system owns would have said they were right. That is the whole reason
 * `OTHER` is retired and these accounts are `REVENUE`.
 *
 * Each test below therefore asserts the ONE thing that catches it: that
 * the Income Statement's net income and the movement in retained earnings
 * are the same number, on the same books, for the same period.
 *
 * ── The books ───────────────────────────────────────────────────────────
 *
 * `seedSeptemberLedger` (shared with S-15 and the INV-09/INV-15 suite) —
 * September 2026:
 *
 *   revenue        4100  300,000.00   4200  100,000.00
 *   less returns   4910   25,000.00   (contra-revenue, DEBIT balance)
 *   NET SALES             375,000.00
 *   expenses       5100  150,000.00   6100  45,000.00   6300  30,000.00
 *   TOTAL EXPENSE         225,000.00
 *   OPERATING INCOME      150,000.00
 *   distributions  3110   40,000.00   (profit withdrawal, in September)
 *
 * Each test adds exactly ONE non-operating income event on top of that
 * base, so the figure it contributes is visible in every expectation
 * below as a literal, worked out by hand and never read back from the
 * code under test.
 */

interface Books {
  netIncome: string;
  retainedEarningsChange: string;
}

function buildReports(repos: ReturnType<typeof txRepositories>): ReportServiceImpl {
  return new ReportServiceImpl(
    repos.accounts,
    repos.accountResolver,
    repos.founders,
    repos.reports,
    new BalanceEngineImpl(repos.accounts, repos.moneyAccounts, repos.founders, repos.journalLines),
    eventBus,
    repos.journalLines,
  );
}

/**
 * Reads September's Income Statement, closes September, and returns the two
 * numbers that must agree.
 *
 * The statement is read BEFORE the closing entries are posted, deliberately:
 * the closing entries are dated the period end, so after the close every
 * temporary account is flat and the statement correctly reports nothing.
 * The number under test is the one the founder saw at period end — the one
 * that was published.
 */
async function readStatementThenClose(tx: Prisma.TransactionClient): Promise<Books> {
  const seeded = await seedSeptemberLedger(tx);
  return closeAfterSeeding(tx, seeded.period.id, seeded.marufId);
}

async function closeAfterSeeding(
  tx: Prisma.TransactionClient,
  periodId: string,
  founderId: string,
): Promise<Books> {
  const reports = buildReports(txRepositories(tx));
  const incomeStatement = await reports.getIncomeStatement({
    startDate: SEPTEMBER_START,
    endDate: SEPTEMBER_END,
  });

  const close = makeCloseService(tx);
  await close.startClose(periodId, founderId);
  await settleReviewSteps(close, periodId, founderId);
  await close.postClosingEntries(periodId, founderId);

  return {
    netIncome: incomeStatement.netIncome.amount.toFixed(2),
    // Read with raw SQL, not through Balance Engine or the close's own
    // verification result: an assertion must not be able to pass because
    // the thing under test agreed with itself.
    retainedEarningsChange: (await septemberMovement(tx, '3300')).toFixed(2),
  };
}

describe.runIf(dbAvailable)('non-operating income is closed into equity, not stranded', () => {
  it('a gain on asset disposal reaches retained earnings — the published profit and the equity movement are the same number', async () => {
    await withRollback(async (tx) => {
      const seeded = await seedSeptemberLedger(tx);

      // A real disposal, not a bare credit: equipment bought in July for
      // 50,000 and sold in September for 70,000 — a 20,000 gain, posted to
      // its own account rather than netted against the asset (AS-05,
      // founder decision 2026-07-27).
      await post(tx, {
        entryType: 'ASSET_CONVERSION',
        entryDate: BEFORE_SEPTEMBER,
        founderId: seeded.marufId,
        reason: 'Equipment purchased',
        moneyAccountId: seeded.moneyAccountId,
        moneyLines: [{ code: '1100', credit: '50000.00' }],
        lines: [{ code: '1500', debit: '50000.00' }],
      });
      await post(tx, {
        entryType: 'ASSET_DISPOSAL',
        entryDate: IN_SEPTEMBER,
        founderId: seeded.marufId,
        reason: 'Equipment sold above net book value',
        moneyAccountId: seeded.moneyAccountId,
        moneyLines: [{ code: '1100', debit: '70000.00' }],
        lines: [
          { code: '1500', credit: '50000.00' },
          { code: '7100', credit: '20000.00' },
        ],
      });

      const books = await closeAfterSeeding(tx, seeded.period.id, seeded.marufId);

      //   operating income      150,000.00
      // + gain on disposal       20,000.00
      //   NET INCOME            170,000.00
      // − distributions          40,000.00
      //   ΔRETAINED EARNINGS    130,000.00
      expect(books.netIncome).toBe('170000.00');
      expect(books.retainedEarningsChange).toBe('130000.00');

      // The gain was CLOSED, not merely reported. A balance surviving here
      // is the compounding error: it rides into next year and every year
      // after, and no statement ever shows it again.
      expect((await septemberMovement(tx, '7100')).toFixed(2)).toBe('0.00');
    });
  });

  it('interest income reaches retained earnings', async () => {
    await withRollback(async (tx) => {
      const seeded = await seedSeptemberLedger(tx);
      await post(tx, {
        entryType: 'REVENUE',
        entryDate: IN_SEPTEMBER,
        founderId: seeded.marufId,
        reason: 'Bank interest credited',
        moneyAccountId: seeded.moneyAccountId,
        moneyLines: [{ code: '1100', debit: '5000.00' }],
        lines: [{ code: '7300', credit: '5000.00' }],
      });

      const books = await closeAfterSeeding(tx, seeded.period.id, seeded.marufId);

      // 150,000.00 + 5,000.00 = 155,000.00; less 40,000.00 = 115,000.00
      expect(books.netIncome).toBe('155000.00');
      expect(books.retainedEarningsChange).toBe('115000.00');
      expect((await septemberMovement(tx, '7300')).toFixed(2)).toBe('0.00');
    });
  });

  it('other income reaches retained earnings', async () => {
    await withRollback(async (tx) => {
      const seeded = await seedSeptemberLedger(tx);
      await post(tx, {
        entryType: 'REVENUE',
        entryDate: IN_SEPTEMBER,
        founderId: seeded.marufId,
        reason: 'Scrap sale — not a client payment',
        moneyAccountId: seeded.moneyAccountId,
        moneyLines: [{ code: '1100', debit: '3000.00' }],
        lines: [{ code: '7200', credit: '3000.00' }],
      });

      const books = await closeAfterSeeding(tx, seeded.period.id, seeded.marufId);

      // 150,000.00 + 3,000.00 = 153,000.00; less 40,000.00 = 113,000.00
      expect(books.netIncome).toBe('153000.00');
      expect(books.retainedEarningsChange).toBe('113000.00');
      expect((await septemberMovement(tx, '7200')).toFixed(2)).toBe('0.00');
    });
  });

  it('the base September books still tie out — the guard against a fix that only moves the error', async () => {
    await withRollback(async (tx) => {
      const books = await readStatementThenClose(tx);
      expect(books.netIncome).toBe('150000.00');
      expect(books.retainedEarningsChange).toBe('110000.00');
    });
  });

  it('a gain on disposal is reported as Other Income, never folded into sales', async () => {
    await withRollback(async (tx) => {
      const seeded = await seedSeptemberLedger(tx);
      await post(tx, {
        entryType: 'REVENUE',
        entryDate: IN_SEPTEMBER,
        founderId: seeded.marufId,
        reason: 'Bank interest credited',
        moneyAccountId: seeded.moneyAccountId,
        moneyLines: [{ code: '1100', debit: '5000.00' }],
        lines: [{ code: '7300', credit: '5000.00' }],
      });

      const reports = buildReports(txRepositories(tx));
      const is = await reports.getIncomeStatement({
        startDate: SEPTEMBER_START,
        endDate: SEPTEMBER_END,
      });

      // Typing these accounts REVENUE must not promote them into sales.
      // Gross margin (F-34) is computed on net sales, so a 5,000 interest
      // receipt landing in Revenue would flatter the margin on trading the
      // business never did. `incomeStatementClass = NON_OPERATING` is what
      // keeps them apart, which is exactly why the reclassification sets
      // it rather than relying on the account type alone.
      expect(is.revenue.total.amount.toFixed(2)).toBe('400000.00');
      expect(is.netSales.amount.toFixed(2)).toBe('375000.00');
      expect(is.operatingIncome.amount.toFixed(2)).toBe('150000.00');
      expect(is.otherIncome.lines.map((line) => line.accountCode)).toEqual(['7300']);
      expect(is.otherIncome.total.amount.toFixed(2)).toBe('5000.00');
      expect(is.netIncome.amount.toFixed(2)).toBe('155000.00');
    });
  });
});

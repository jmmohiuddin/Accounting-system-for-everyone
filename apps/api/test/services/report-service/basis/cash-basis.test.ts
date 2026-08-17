import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../../src/errors/AppError.js';
import { isLiveDatabaseAvailable, withRollback } from '../../../helpers/db-test.js';
import { findTier1Terms } from '../../../lint/tier1-terms.js';
import {
  PERIOD,
  SEPTEMBER_END,
  makeReports,
  money,
  seedSeptember2044,
} from './september-2044-ledger.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * FR-155 / FR-156 / TR-RPT-03 — the cash-basis filter, against a
 * hand-computed ledger.
 *
 * ══ THE LEDGER, WORKED OUT BY HAND ═════════════════════════════════════
 *
 * One month, September 2044 (far from the seeded statutory year so nothing
 * in the seed can reach it). Six events, chosen because each one is a
 * DIFFERENT category of TR-RPT-03's rule and no two of them behave alike:
 *
 *   1. INVOICE issued          4100 Revenue          CREDIT 100,000.00
 *                              1200 Receivable       DEBIT  100,000.00
 *   2. RECEIPT against it       1100 Bank             DEBIT   60,000.00
 *                              1200 Receivable       CREDIT  60,000.00
 *   3. BILL recorded            6100 Facilities       DEBIT   50,000.00
 *                              2100 Payable          CREDIT  50,000.00
 *   4. PAYMENT against it       2100 Payable          DEBIT   30,000.00
 *                              1100 Bank             CREDIT  30,000.00
 *   5. Office expense, paid     6900 Office           DEBIT   20,000.00
 *      (no provenance stamp)    1100 Bank             CREDIT  20,000.00
 *   6. Depreciation             6700 Depreciation     DEBIT   10,000.00
 *                              1500 Fixed Assets      CREDIT  10,000.00
 *
 * ── ACCRUAL BASIS ─────────────────────────────────────────────────────
 *   income   100,000.00                     (the invoice, when earned)
 *   costs     80,000.00  = 50,000 + 20,000 + 10,000
 *   NET       20,000.00
 *
 * ── CASH BASIS ────────────────────────────────────────────────────────
 *   4100  the invoice entry is removed → 0; the receipt adds back 60,000
 *   6100  the bill entry is removed → 0; the payment adds back 30,000
 *   6900  no stamp, already cash-timed → 20,000, untouched
 *   6700  depreciation, no cash ever moves → 0
 *
 *   income    60,000.00
 *   costs     50,000.00  = 30,000 + 20,000
 *   NET       10,000.00
 *
 * ── THE RECONCILIATION, WHICH MUST ADD UP EXACTLY ─────────────────────
 *   revenue removed           +100,000.00
 *   revenue added back         −60,000.00
 *   expense removed            −50,000.00
 *   expense added back         +30,000.00
 *   depreciation excluded      −10,000.00
 *                              ───────────
 *   difference                  10,000.00   = 20,000 − 10,000  ✓
 *
 * That identity is the whole of FR-156. A comparison screen whose itemized
 * parts do not sum to the gap it reports teaches the concept WRONGLY, which
 * is worse than not teaching it, so it is asserted directly below.
 */

function lineFor(
  sections: { lines: { accountCode: string; figure: { amount: Prisma.Decimal } }[] },
  code: string,
) {
  return sections.lines.find((line) => line.accountCode === code);
}

describe.runIf(dbAvailable)('Income Statement on the accrual basis (the baseline)', () => {
  it('reports every figure in the hand-computed ledger', async () => {
    await withRollback(async (tx) => {
      await seedSeptember2044(tx);
      const reports = await makeReports(tx);

      const statement = await reports.getIncomeStatement(PERIOD);

      expect(statement.header.basis).toBe('ACCRUAL');
      // Null, not a zeroed summary: no filter was applied, which is a
      // different fact from a filter that changed nothing.
      expect(statement.cashBasis).toBeNull();

      expect(lineFor(statement.revenue, '4100')?.figure.amount).toEqual(money('100000.00'));
      expect(lineFor(statement.operatingExpenses, '6100')?.figure.amount).toEqual(
        money('50000.00'),
      );
      expect(lineFor(statement.operatingExpenses, '6900')?.figure.amount).toEqual(
        money('20000.00'),
      );
      expect(lineFor(statement.operatingExpenses, '6700')?.figure.amount).toEqual(
        money('10000.00'),
      );
      expect(statement.netSales.amount).toEqual(money('100000.00'));
      expect(statement.operatingExpenses.total.amount).toEqual(money('80000.00'));
      expect(statement.netIncome.amount).toEqual(money('20000.00'));
    });
  });
});

describe.runIf(dbAvailable)('Income Statement on the cash basis (FR-155, TR-RPT-03)', () => {
  it('reports income when it was received and costs when they were paid', async () => {
    await withRollback(async (tx) => {
      await seedSeptember2044(tx);
      const reports = await makeReports(tx);

      const statement = await reports.getIncomeStatement({ ...PERIOD, basis: 'CASH' });

      // The stamp says what was ACTUALLY applied — the whole of INV-18's
      // disclosure half, and the thing `makeHeader`'s hardcoded constant
      // could never have said.
      expect(statement.header.basis).toBe('CASH');
      expect(statement.header.title).toBe('Income Statement (cash basis)');

      // 4100: the invoice's own recognition is gone, and 60,000 of receipt
      // is added back against the account the invoice recognised.
      expect(lineFor(statement.revenue, '4100')?.figure.amount).toEqual(money('60000.00'));
      // 6100: the bill's recognition is gone, and 30,000 of payment lands
      // on the account the bill recognised.
      expect(lineFor(statement.operatingExpenses, '6100')?.figure.amount).toEqual(
        money('30000.00'),
      );
      // 6900: no stamp, so already cash-timed. UNTOUCHED — this is the line
      // that proves the cash basis is a filter and not a rebuild.
      expect(lineFor(statement.operatingExpenses, '6900')?.figure.amount).toEqual(
        money('20000.00'),
      );
      // 6700: gone entirely. Not "zero because nothing was posted" — 10,000
      // was posted and the basis removes it.
      expect(lineFor(statement.operatingExpenses, '6700')).toBeUndefined();

      expect(statement.netSales.amount).toEqual(money('60000.00'));
      expect(statement.operatingExpenses.total.amount).toEqual(money('50000.00'));
      expect(statement.netIncome.amount).toEqual(money('10000.00'));
    });
  });

  it('shows no gross profit line, and says why (TR-RPT-03)', async () => {
    await withRollback(async (tx) => {
      await seedSeptember2044(tx);
      const reports = await makeReports(tx);

      const cash = await reports.getIncomeStatement({ ...PERIOD, basis: 'CASH' });
      const accrual = await reports.getIncomeStatement(PERIOD);

      // "cash basis has no gross profit line and the report must say so
      // rather than showing a wrong one" — verbatim from the requirement.
      expect(cash.grossProfitMargin).toBeNull();
      expect(cash.cogsNote).toContain('no gross profit line on a cash basis');
      // The accrual statement is unaffected: this business sells services,
      // so its margin is 100% of net sales and the note explains the absent
      // cost of sales instead.
      expect(accrual.grossProfitMargin).toEqual(money('100.00'));
      expect(accrual.cogsNote).not.toContain('no gross profit line on a cash basis');
    });
  });

  it('states what the filter did, in figures', async () => {
    await withRollback(async (tx) => {
      await seedSeptember2044(tx);
      const reports = await makeReports(tx);

      const statement = await reports.getIncomeStatement({ ...PERIOD, basis: 'CASH' });
      const adjustments = statement.cashBasis!.adjustments;

      expect(adjustments.revenueRemoved).toEqual(money('100000.00'));
      expect(adjustments.revenueAddedBack).toEqual(money('60000.00'));
      expect(adjustments.expenseRemoved).toEqual(money('50000.00'));
      expect(adjustments.expenseAddedBack).toEqual(money('30000.00'));
      expect(adjustments.nonCashExpenseExcluded).toEqual(money('10000.00'));
      // Nothing in this ledger is an accrual with no invoice or bill behind
      // it, so nothing is understated and no fourth note appears.
      expect(adjustments.notYetReTimed).toEqual(money('0.00'));
      expect(adjustments.unattributed).toEqual(money('0.00'));
      expect(statement.cashBasis!.notes).toHaveLength(2);
    });
  });

  it('refuses a cash basis on the statements it has no definition for', async () => {
    await withRollback(async (tx) => {
      const reports = await makeReports(tx);

      // Refused, never silently produced under a CASH stamp. An accrual
      // Balance Sheet labelled "cash basis" that still carries Accounts
      // Receivable is not a near-miss — it is a false claim about the
      // business.
      await expect(
        reports.getBalanceSheet({ asOf: SEPTEMBER_END, basis: 'CASH' }),
      ).rejects.toBeInstanceOf(ValidationError);
      await expect(reports.getTrialBalance({ basis: 'CASH' })).rejects.toBeInstanceOf(
        ValidationError,
      );
      await expect(
        reports.getStatementOfRetainedEarnings({ ...PERIOD, basis: 'CASH' }),
      ).rejects.toBeInstanceOf(ValidationError);
      await expect(
        reports.getFinancialStatements({ ...PERIOD, basis: 'CASH' }),
      ).rejects.toBeInstanceOf(ValidationError);

      // And every one of them still works on the basis it can produce.
      await expect(reports.getBalanceSheet({ asOf: SEPTEMBER_END })).resolves.toBeDefined();
      expect((await reports.getTrialBalance()).header.basis).toBe('ACCRUAL');
    });
  });
});

describe.runIf(dbAvailable)('The cash-versus-accrual comparison (FR-156)', () => {
  it('puts the same period both ways, with every difference named', async () => {
    await withRollback(async (tx) => {
      await seedSeptember2044(tx);
      const reports = await makeReports(tx);

      const comparison = await reports.getBasisComparison(PERIOD);

      expect(comparison.accrualStatement.netIncome.amount).toEqual(money('20000.00'));
      expect(comparison.cashStatement.netIncome.amount).toEqual(money('10000.00'));
      expect(comparison.netIncomeDifference).toEqual(money('10000.00'));

      const byLabel = new Map(comparison.lines.map((line) => [line.label, line]));
      expect(byLabel.get('Income')!.accrual).toEqual(money('100000.00'));
      expect(byLabel.get('Income')!.cash).toEqual(money('60000.00'));
      expect(byLabel.get('Income')!.difference).toEqual(money('40000.00'));
      expect(byLabel.get('Costs')!.accrual).toEqual(money('80000.00'));
      expect(byLabel.get('Costs')!.cash).toEqual(money('50000.00'));
      expect(byLabel.get('Depreciation')!.accrual).toEqual(money('10000.00'));
      expect(byLabel.get('Depreciation')!.cash).toEqual(money('0.00'));
      expect(byLabel.get('Profit')!.difference).toEqual(money('10000.00'));

      // Every row says what its own gap IS. A comparison that shows two
      // numbers and their difference without naming the cause teaches
      // nothing, which is the one thing FR-156 asks it to do.
      for (const line of comparison.lines) {
        expect(line.explanation.length, line.label).toBeGreaterThan(40);
      }
    });
  });

  it('itemizes the difference into parts that sum to it EXACTLY', async () => {
    await withRollback(async (tx) => {
      await seedSeptember2044(tx);
      const reports = await makeReports(tx);

      const comparison = await reports.getBasisComparison(PERIOD);

      // The identity the whole screen rests on. Written out by hand from
      // this file's header, in the order the reconciliation reports them.
      expect(comparison.reconciliation.map((line) => line.difference.toFixed(2))).toEqual([
        '100000.00', // income invoiced, not yet received
        '-60000.00', // income received for other periods
        '-50000.00', // costs incurred, not yet paid
        '30000.00', // costs paid for other periods
        '-10000.00', // depreciation
      ]);

      const summed = comparison.reconciliation.reduce(
        (total, line) => total.plus(line.difference),
        money('0'),
      );
      expect(summed).toEqual(comparison.netIncomeDifference);
      expect(summed).toEqual(money('10000.00'));
    });
  });

  it('draws both columns from one ledger — the accrual column matches the statement itself', async () => {
    await withRollback(async (tx) => {
      await seedSeptember2044(tx);
      const reports = await makeReports(tx);

      const [comparison, standalone] = await Promise.all([
        reports.getBasisComparison(PERIOD),
        reports.getIncomeStatement(PERIOD),
      ]);

      // If the comparison built its accrual column any other way, the gap it
      // reports would measure the difference between two implementations as
      // well as between two bases, and nothing would say which was which.
      expect(comparison.accrualStatement.netIncome.amount).toEqual(standalone.netIncome.amount);
      expect(comparison.accrualStatement.operatingExpenses.total.amount).toEqual(
        standalone.operatingExpenses.total.amount,
      );
      expect(comparison.header.basis).toBe('ACCRUAL');
      expect(comparison.cashStatement.header.basis).toBe('CASH');
    });
  });
});

describe.runIf(dbAvailable)('money the filter cannot attribute', () => {
  it('reports a receipt whose invoice never reached the books, rather than losing it', async () => {
    await withRollback(async (tx) => {
      const seeded = await seedSeptember2044(tx);
      // Break the link between the invoice and its recognition entry — the
      // shape a posting path that forgets to register its subledger link
      // leaves behind. The receipt's 60,000 now has no revenue account to
      // land on.
      await tx.invoice.update({
        where: { id: seeded.invoice.id },
        data: { journalEntryId: null },
      });

      const reports = await makeReports(tx);
      const statement = await reports.getIncomeStatement({ ...PERIOD, basis: 'CASH' });

      expect(statement.cashBasis!.adjustments.unattributed).toEqual(money('60000.00'));
      // Reported as its own note, with the figure — never dropped. Cash
      // income understating by 60,000 with nothing on the page explaining it
      // is the failure this note exists to prevent.
      expect(statement.cashBasis!.notes.some((note) => note.includes('60000.00'))).toBe(true);
      // The invoice's own recognition is still excluded (it is stamped
      // INVOICE), so revenue does not silently reappear either.
      expect(lineFor(statement.revenue, '4100')).toBeUndefined();
    });
  });

  it('is written in words a reader who has never heard of accrual accounting can follow', async () => {
    await withRollback(async (tx) => {
      await seedSeptember2044(tx);
      const reports = await makeReports(tx);
      const comparison = await reports.getBasisComparison(PERIOD);

      // Document 8 §13.3 V-01, enforced HERE and not only on the page.
      //
      // The comparison screen is deliberately NOT hidden behind Accounting
      // mode: FR-156 calls it "the screen that teaches the concept", and the
      // reader it teaches is precisely the one who does not know the words.
      // Every sentence on it is written by this service, so the vocabulary
      // rule has to bind the service — a page-level test would only ever
      // judge the fixture a component test happened to supply.
      //
      // The web guard (`apps/web/src/mode/tier1-terms.ts`) walks a rendered
      // tree and so can only see strings some test put on screen. This walks
      // the real ones.
      const userFacingText = [
        ...comparison.lines.flatMap((line) => [line.label, line.explanation]),
        ...comparison.reconciliation.flatMap((line) => [line.label, line.explanation]),
        ...comparison.notes,
        ...(comparison.cashStatement.cashBasis?.notes ?? []),
        comparison.cashStatement.cogsNote,
        comparison.cashStatement.header.basisNote,
      ];

      const violations = userFacingText
        .map((text) => ({ text, terms: findTier1Terms(text) }))
        .filter((entry) => entry.terms.length > 0);

      expect(
        violations,
        violations.length === 0
          ? ''
          : `${violations.length} sentence(s) on the comparison use accounting vocabulary:\n` +
              violations.map((entry) => `  [${entry.terms.join(', ')}] ${entry.text}`).join('\n'),
      ).toEqual([]);

      // R-09: the guard is shown FAILING on something, or it is only an
      // assertion that today's strings happen to be clean. The ACCRUAL basis
      // note is the natural specimen — it says "Accrual basis" in its first
      // two words, deliberately, because it appears only on the statement
      // pages, which are Accounting-mode surfaces. That it trips the guard
      // is what proves the guard is live, and why the comparison's own text
      // had to be written differently.
      expect(findTier1Terms(comparison.accrualStatement.header.basisNote)).toContain('accrual');
    });
  });
});

import type { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { runLedgerVerification } from '../../src/verification/ledger-verification.js';
import type { CheckResult } from '../../src/verification/types.js';
import {
  bypassTriggersForTest,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';
import {
  PERIOD,
  makeReports,
  money,
  seedSeptember2044,
} from '../services/report-service/basis/september-2044-ledger.js';

/**
 * INV-18 — "report basis correctly applied" — wired into the Ledger
 * Verification Engine (R-08: no engine ships without its invariant in the
 * verification engine).
 *
 * INV-18 is named in Document 3's invariant table and had, until now, three
 * comments and no code. That is a worse state than a missing check: the
 * table said it was covered.
 *
 * ── Why the corruption below is not exotic ─────────────────────────────
 *
 * Both cases are one column each, and both are shapes a real bug produces.
 * A cash-basis report is a filter keyed on the `source_type` stamp, so:
 *
 *   * a receipt whose stamp is missing survives the filter AND has its
 *     amount added back — the same money twice;
 *   * an invoice whose recognition never reached the ledger leaves its
 *     receipt with no revenue account to land on — money that moved,
 *     reported nowhere.
 *
 * Neither corrupts the ledger in any way another check can see: every entry
 * still balances, the trial balance still ties, and the accrual statements
 * are all still correct. Only the cash-basis view is wrong, which is exactly
 * what INV-18 is for.
 *
 * Per R-09 / TR-VER-02, every case here is shown FAILING on a real
 * violation — a check nobody can make fail has not been shown to work.
 */

const dbAvailable = await isLiveDatabaseAvailable();

function find(checks: CheckResult[], id: string): CheckResult {
  const check = checks.find((c) => c.id === id);
  if (!check) throw new Error(`Verification check "${id}" is not registered`);
  return check;
}

async function basisCheck(tx: Prisma.TransactionClient): Promise<CheckResult> {
  return find((await runLedgerVerification(tx)).checks, 'report-basis-correctly-applied');
}

describe.runIf(dbAvailable)('INV-18 — the report basis is correctly applied', () => {
  it('PASSES on a ledger whose settlements are all stamped and attributable', async () => {
    await withRollback(async (tx) => {
      await seedSeptember2044(tx);

      const check = await basisCheck(tx);

      expect(check.status).toBe('PASS');
      expect(check.message).toContain('marked as a settlement');
    });
  });

  it('PASSES on an empty ledger — vacuously, and that is correct', async () => {
    await withRollback(async (tx) => {
      // A book with no receipts and no bills cannot get the basis wrong.
      // Pinned so the check is known to be capable of passing on its own,
      // rather than only ever passing because a fixture happened to be right.
      expect((await basisCheck(tx)).status).toBe('PASS');
    });
  });

  it('FAILS when a receipt is not marked as a settlement — it would be counted twice', async () => {
    await withRollback(async (tx) => {
      const seeded = await seedSeptember2044(tx);
      // Trigger 5 (BR-02) makes a posted entry immutable, so this state
      // cannot be reached through any supported path — which is exactly why
      // it has to be manufactured. Same convention as the rest of the
      // Financial Invariant Test Suite.
      await bypassTriggersForTest(tx);
      // The stamp is what takes the receipt entry OUT of a cash-basis read
      // before its amount is added back. Without it the entry survives the
      // filter and the amount is added on top of it.
      await tx.journalEntry.update({
        where: { id: seeded.receiptEntry.id },
        data: { sourceType: null },
      });

      const check = await basisCheck(tx);

      expect(check.status).toBe('FAIL');
      expect(check.message).toContain('counted twice');
      expect(check.message).toContain(seeded.receiptEntry.id);
    });
  });

  it('FAILS when a payment carries the wrong stamp, not merely a missing one', async () => {
    await withRollback(async (tx) => {
      const seeded = await seedSeptember2044(tx);
      await bypassTriggersForTest(tx);
      // A wrong stamp is the likelier bug of the two — a posting path that
      // copies its provenance from the wrong constant — and it is the one a
      // null check alone would miss entirely.
      await tx.journalEntry.update({
        where: { id: seeded.paymentEntry.id },
        data: { sourceType: 'BILL' },
      });

      const check = await basisCheck(tx);

      expect(check.status).toBe('FAIL');
      expect(check.message).toContain('marked "BILL"');
    });
  });

  it('FAILS when a settled invoice reaches no revenue account at all', async () => {
    await withRollback(async (tx) => {
      const seeded = await seedSeptember2044(tx);
      // The invoice's recognition entry is unlinked, so its receipt's 60,000
      // has no revenue account to be attributed to. Cash-basis income
      // silently understates by the whole amount.
      await tx.invoice.update({
        where: { id: seeded.invoice.id },
        data: { journalEntryId: null },
      });

      const check = await basisCheck(tx);

      expect(check.status).toBe('FAIL');
      expect(check.message).toContain('reach no income or cost account');
    });
  });

  it('does not complain about an UNSETTLED invoice that has not posted', async () => {
    await withRollback(async (tx) => {
      const seeded = await seedSeptember2044(tx);
      // Delete the receipt, then unlink the invoice. An invoice nobody has
      // paid contributes nothing to a cash basis, so an unposted one is a
      // different problem (and one `no-orphan-references` already owns).
      // A check that flagged it would cry wolf on every draft invoice.
      await tx.receipt.deleteMany({ where: { invoiceId: seeded.invoice.id } });
      await tx.invoice.update({
        where: { id: seeded.invoice.id },
        data: { journalEntryId: null },
      });

      expect((await basisCheck(tx)).status).toBe('PASS');
    });
  });

  it('is the fourteenth check, and the engine runs it', async () => {
    await withRollback(async (tx) => {
      // The header comment in ledger-verification.ts numbers its checks, and
      // that count has silently lied before (it said "eight" while seven
      // ran, and the missing one was INV-03). Asserting the registration
      // here is what stops INV-18 becoming the next one.
      const report = await runLedgerVerification(tx);
      // Fifteen since INV-10 gained its third leg (`cash-flow-ties-to-cash`,
      // TR-RPT-02), and sixteen since INV-13 registered
      // `depreciation-within-ceiling` (TR-DEP-01, M12). The number is
      // asserted, not the position — what this test protects is that a
      // registered check is actually RUN.
      expect(report.checks).toHaveLength(16);
      expect(report.checks.map((check) => check.id)).toContain('report-basis-correctly-applied');
    });
  });
});

describe.runIf(dbAvailable)('what the corruption does to the reports themselves', () => {
  it('an unstamped receipt loses its income from the cash view entirely', async () => {
    await withRollback(async (tx) => {
      const seeded = await seedSeptember2044(tx);
      const reports = await makeReports(tx);

      const before = await reports.getIncomeStatement({ ...PERIOD, basis: 'CASH' });
      expect(before.netSales.amount).toEqual(money('60000.00'));

      await bypassTriggersForTest(tx);
      await tx.journalEntry.update({
        where: { id: seeded.receiptEntry.id },
        data: { sourceType: null },
      });

      // This is the point of INV-18 existing at all. The lens refuses to add
      // back a settlement the filter kept — that guard is what stops the
      // money being counted twice — so an unstamped receipt is not
      // double-counted; it DISAPPEARS. The entry it now falls back on
      // (`DEBIT Bank / CREDIT Receivable`) posts no revenue at all, so
      // 60,000 that genuinely arrived is reported nowhere.
      //
      // Either way the figure is wrong, and wrong quietly: the ledger is
      // untouched, every entry still balances, and no other check in the
      // engine can see it.
      const after = await reports.getIncomeStatement({ ...PERIOD, basis: 'CASH' });
      expect(after.netSales.amount).toEqual(money('0.00'));
      expect(after.revenue.lines.find((line) => line.accountCode === '4100')).toBeUndefined();

      // The accrual statement is completely unaffected, which is why an
      // accrual-only test suite would never have found this.
      const accrual = await reports.getIncomeStatement(PERIOD);
      expect(accrual.netIncome.amount).toEqual(money('20000.00'));
    });
  });
});

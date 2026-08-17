import { describe, expect, it } from 'vitest';
import {
  runLedgerVerification,
  type VerificationReport,
} from '../../src/verification/ledger-verification.js';
import {
  bypassTriggersForTest,
  createTestMoneyAccount,
  getSeededAccount,
  getSeededFounders,
  insertJournalEntry,
  insertJournalLine,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * INV-10's THIRD leg (TR-RPT-02), proved able to fail.
 *
 * "Ending cash on the Cash Flow Statement, cash on the Balance Sheet, and
 * the sum of money-location balances must all be equal." Two of those three
 * have been asserted against each other since the statements landed; the
 * third could not be, because no Cash Flow Statement existed. It does now,
 * and `cash-flow-ties-to-cash` closes the triangle.
 *
 * R-09 / TR-VER-02: a check that nobody can make fail is worse than a
 * missing one, because it occupies the slot where the real check would go
 * and reports PASS forever. Both failure routes below are exercised, and the
 * corrupt states are manufactured with `bypassTriggersForTest` and with the
 * deferred-trigger window, because the database is specifically built to
 * make these states unwritable through the normal path — which is the exact
 * "what if the write-time defence failed" scenario the engine exists for.
 */

function getCheck(report: VerificationReport, id: string) {
  const found = report.checks.find((check) => check.id === id);
  if (!found) throw new Error(`No check with id "${id}" in report`);
  return found;
}

const CHECK_ID = 'cash-flow-ties-to-cash';

describe.skipIf(!dbAvailable)("INV-10's third leg — cash-flow-ties-to-cash", () => {
  it('is registered, and the engine runs it', async () => {
    await withRollback(async (tx) => {
      const report = await runLedgerVerification(tx);
      expect(report.checks.map((check) => check.id)).toContain(CHECK_ID);
    });
  });

  it('PASSes when cash moved against a classified account', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await getSeededAccount(tx, '1100');
      const revenue = await getSeededAccount(tx, '4100');
      const money = await createTestMoneyAccount(tx);
      const entry = await insertJournalEntry(tx, {
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: bank.id,
        debit: '500.00',
        moneyAccountId: money.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: revenue.id,
        credit: '500.00',
      });

      const check = getCheck(await runLedgerVerification(tx), CHECK_ID);
      expect(check.status).toBe('PASS');
      // All three derivations, stated. A PASS message that named only one
      // figure would not show that three were compared.
      expect(check.details).toMatchObject({
        cashFlowStatementEndingCash: '500.00',
        balanceSheetCash: '500.00',
        moneyLocationTotal: '500.00',
      });
    });
  });

  it('FAILs when a cash line has lost the counter-leg that classifies it', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await getSeededAccount(tx, '1100');
      const money = await createTestMoneyAccount(tx);

      // Triggers suspended: an entry with one leg and nothing to balance it
      // cannot be written through the normal path, which is the point — this
      // is what the ledger would look like if one of them had a bug.
      await bypassTriggersForTest(tx);
      const entry = await insertJournalEntry(tx, {
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: bank.id,
        debit: '500.00',
        moneyAccountId: money.id,
      });

      const check = getCheck(await runLedgerVerification(tx), CHECK_ID);
      expect(check.status).toBe('FAIL');
      // The consequence, in the terms a reader of the statements needs: two
      // reports would publish different amounts of the same money. 500 sits
      // in the bank and on the Balance Sheet; the Cash Flow Statement has
      // nothing to attribute it to and would end on zero.
      expect(check.details).toMatchObject({
        cashFlowStatementEndingCash: '0.00',
        balanceSheetCash: '500.00',
        moneyLocationTotal: '500.00',
      });
      expect(check.message).toMatch(/different amounts of the same money/);
    });
  });

  it('FAILs when a cash entry is unbalanced, and says what that does to the statements', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await getSeededAccount(tx, '1100');
      const revenue = await getSeededAccount(tx, '4100');
      const money = await createTestMoneyAccount(tx);
      const entry = await insertJournalEntry(tx, {
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: bank.id,
        debit: '500.00',
        moneyAccountId: money.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: revenue.id,
        credit: '450.00',
      });
      // Deliberately never calling checkDeferredConstraintsNow: Trigger 1
      // only fires at COMMIT, so the unbalanced state is genuinely sitting in
      // the table.

      const report = await runLedgerVerification(tx);
      expect(getCheck(report, CHECK_ID).status).toBe('FAIL');
      expect(getCheck(report, CHECK_ID).details).toMatchObject({
        cashFlowStatementEndingCash: '450.00',
        balanceSheetCash: '500.00',
      });
      // The same corruption, reported by two checks in two different
      // vocabularies — deliberately, and not a duplicate. One says the entry
      // is broken; this one says the Cash Flow Statement and the Balance
      // Sheet would disagree about how much money the business has, which is
      // what a reader of those two reports needs to be told.
      expect(getCheck(report, 'journal-entries-balanced').status).toBe('FAIL');
    });
  });

  it('WARNs — never FAILs — when cash moved against an unclassified account', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await getSeededAccount(tx, '1100');
      // 3800 Opening Balance Suspense carries no `cashFlowClass` by design:
      // it is a plug, not an activity. Money can legitimately face it, so a
      // FAIL here would fire on any book that recorded an opening balance.
      const suspense = await getSeededAccount(tx, '3800');
      const money = await createTestMoneyAccount(tx);
      const entry = await insertJournalEntry(tx, {
        entryType: 'OPENING_BALANCE',
        createdByFounderId: maruf.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: bank.id,
        debit: '900.00',
        moneyAccountId: money.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: suspense.id,
        credit: '900.00',
      });

      const check = getCheck(await runLedgerVerification(tx), CHECK_ID);
      expect(check.status).toBe('WARNING');
      // No money is missing — the three views still agree. What is missing
      // is the ability to say which activity the money belonged to.
      expect(check.message).toMatch(/no money is missing/);
      // The account by NAME, never by number, and no amounts: a WARNING is
      // the one status the user-facing Verification Report prints verbatim
      // (see `verification-report.service.ts`), so this sentence has to obey
      // GAC-06 at source.
      expect(check.message).toContain('Opening Balance Suspense');
      expect(check.message).not.toMatch(/\b\d{4}\b/);
      // The figures are still there for whoever is debugging — in `details`,
      // which no Simple-Mode screen renders.
      expect(check.details).toMatchObject({
        cashFlowStatementEndingCash: '900.00',
        balanceSheetCash: '900.00',
        moneyLocationTotal: '900.00',
      });
    });
  });

  it('does not count a transfer between two money locations as unclassified', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await getSeededAccount(tx, '1100');
      const cash = await getSeededAccount(tx, '1150');
      const bankLocation = await createTestMoneyAccount(tx, { type: 'BANK' });
      const cashLocation = await createTestMoneyAccount(tx, { type: 'CASH', name: 'Box' });

      // Fund the bank first, or the transfer would drive it negative.
      const funding = await insertJournalEntry(tx, {
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
      });
      const capital = await getSeededAccount(tx, '3100');
      await insertJournalLine(tx, {
        journalEntryId: funding.id,
        accountId: bank.id,
        debit: '1000.00',
        moneyAccountId: bankLocation.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: funding.id,
        accountId: capital.id,
        credit: '1000.00',
        founderId: maruf.id,
      });

      const transfer = await insertJournalEntry(tx, {
        entryType: 'TRANSFER',
        createdByFounderId: maruf.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: transfer.id,
        accountId: cash.id,
        debit: '300.00',
        moneyAccountId: cashLocation.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: transfer.id,
        accountId: bank.id,
        credit: '300.00',
        moneyAccountId: bankLocation.id,
      });

      const check = getCheck(await runLedgerVerification(tx), CHECK_ID);
      // Both legs are cash accounts, so the transfer contributes nothing to
      // any section — and nothing to the unclassified one either. Total cash
      // is unchanged at 1,000 and the check has no complaint.
      expect(check.status).toBe('PASS');
      expect(check.details).toMatchObject({
        cashFlowStatementEndingCash: '1000.00',
        balanceSheetCash: '1000.00',
        moneyLocationTotal: '1000.00',
      });
    });
  });
});

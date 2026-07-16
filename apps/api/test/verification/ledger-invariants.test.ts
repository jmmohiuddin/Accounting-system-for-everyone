import { describe, expect, it } from 'vitest';
import { generateId } from '../../src/lib/id.js';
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

/**
 * Financial Invariant Test Suite — proves the Ledger Verification Engine
 * (src/verification/ledger-verification.ts) actually detects the
 * violations it claims to, not just that it runs without throwing. Each
 * bad state below is constructed via bypassTriggersForTest, because the
 * six database triggers are specifically designed to make these states
 * unwritable through the normal path — that's the exact "what if the
 * write-time defense somehow failed" scenario this engine exists for.
 */

const dbAvailable = await isLiveDatabaseAvailable();

function getCheck(report: VerificationReport, id: string) {
  const found = report.checks.find((c) => c.id === id);
  if (!found) throw new Error(`No check with id "${id}" in report`);
  return found;
}

describe.skipIf(!dbAvailable)('Financial Invariant Test Suite', () => {
  describe('journal-entries-balanced', () => {
    it('PASSes on a balanced entry', async () => {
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
          debit: '100.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: revenue.id,
          credit: '100.00',
        });

        const report = await runLedgerVerification(tx);
        expect(getCheck(report, 'journal-entries-balanced').status).toBe('PASS');
      });
    });

    it('FAILs when an entry is unbalanced (deferred Trigger 1 has not yet fired)', async () => {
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
          debit: '100.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: revenue.id,
          credit: '90.00',
        });
        // Deliberately never calling checkDeferredConstraintsNow: Trigger 1
        // only fires at COMMIT, so this unbalanced state is genuinely
        // sitting in the table for the engine to catch, exactly as it
        // would if Trigger 1 itself had a bug.

        const report = await runLedgerVerification(tx);
        const check = getCheck(report, 'journal-entries-balanced');
        expect(check.status).toBe('FAIL');
        expect(check.message).toMatch(/unbalanced/);
      });
    });
  });

  describe('no-orphan-journal-lines', () => {
    it('PASSes when every line belongs to a real entry', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const entry = await insertJournalEntry(tx, {
          entryType: 'OPENING_BALANCE',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: bank.id,
          debit: '1.00',
        });

        const report = await runLedgerVerification(tx);
        expect(getCheck(report, 'no-orphan-journal-lines').status).toBe('PASS');
      });
    });

    it('FAILs when a line references a non-existent journal entry', async () => {
      await withRollback(async (tx) => {
        const bank = await getSeededAccount(tx, '1100');
        await bypassTriggersForTest(tx);
        await tx.journalLine.create({
          data: {
            id: generateId(),
            journalEntryId: generateId(),
            accountId: bank.id,
            debit: '1.00',
          },
        });

        const report = await runLedgerVerification(tx);
        expect(getCheck(report, 'no-orphan-journal-lines').status).toBe('FAIL');
      });
    });
  });

  describe('no-orphan-references', () => {
    it('PASSes when every foreign key resolves', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const entry = await insertJournalEntry(tx, {
          entryType: 'OPENING_BALANCE',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: bank.id,
          debit: '1.00',
        });

        const report = await runLedgerVerification(tx);
        expect(getCheck(report, 'no-orphan-references').status).toBe('PASS');
      });
    });

    it('FAILs when a journal_line.account_id points nowhere', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const entry = await insertJournalEntry(tx, {
          entryType: 'OPENING_BALANCE',
          createdByFounderId: maruf.id,
        });
        await bypassTriggersForTest(tx);
        await tx.journalLine.create({
          data: {
            id: generateId(),
            journalEntryId: entry.id,
            accountId: generateId(),
            debit: '1.00',
          },
        });

        const report = await runLedgerVerification(tx);
        const check = getCheck(report, 'no-orphan-references');
        expect(check.status).toBe('FAIL');
        expect(check.message).toMatch(/1 relation/);
      });
    });
  });

  describe('reference-numbers-valid', () => {
    it('PASSes for a normally-assigned reference number', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        await insertJournalEntry(tx, {
          entryType: 'OPENING_BALANCE',
          createdByFounderId: maruf.id,
        });

        const report = await runLedgerVerification(tx);
        expect(getCheck(report, 'reference-numbers-valid').status).toBe('PASS');
      });
    });

    it('FAILs when a reference number is malformed (Trigger 6 bypassed)', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        await bypassTriggersForTest(tx);
        await tx.journalEntry.create({
          data: {
            id: generateId(),
            entryType: 'OPENING_BALANCE',
            entryDate: new Date(),
            createdByFounderId: maruf.id,
            referenceNumber: 'NOT-A-VALID-FORMAT',
          },
        });

        const report = await runLedgerVerification(tx);
        const check = getCheck(report, 'reference-numbers-valid');
        expect(check.status).toBe('FAIL');
        expect(check.message).toMatch(/malformed/);
      });
    });
  });

  describe('money-account-balances-consistent', () => {
    it('PASSes for a money account with journal activity', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const capital = await getSeededAccount(tx, '3100');
        const money = await createTestMoneyAccount(tx);
        const entry = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: bank.id,
          debit: '250.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: capital.id,
          credit: '250.00',
        });

        const report = await runLedgerVerification(tx);
        expect(getCheck(report, 'money-account-balances-consistent').status).toBe('PASS');
      });
    });

    // The WARNING branch ("zero money accounts configured") depends on
    // what already exists in the live database outside this transaction,
    // which this rollback-based harness cannot deterministically control —
    // its aggregation logic (empty-list -> WARNING) is covered instead by
    // the DB-independent unit tests in test/verification/types.test.ts.
  });

  describe('founder-equity-consistent', () => {
    it('PASSes for the standard two seeded founders', async () => {
      await withRollback(async (tx) => {
        const report = await runLedgerVerification(tx);
        expect(getCheck(report, 'founder-equity-consistent').status).toBe('PASS');
      });
    });

    it('FAILs when the founder count is not exactly 2 (Architecture SEC-01)', async () => {
      await withRollback(async (tx) => {
        await tx.founder.create({
          data: { id: generateId(), name: `Extra Test Founder ${generateId()}` },
        });

        const report = await runLedgerVerification(tx);
        const check = getCheck(report, 'founder-equity-consistent');
        expect(check.status).toBe('FAIL');
        expect(check.message).toMatch(/Expected exactly 2 founders/);
      });
    });
  });

  describe('no-negative-cash', () => {
    it('PASSes when no money account is negative', async () => {
      await withRollback(async (tx) => {
        const report = await runLedgerVerification(tx);
        expect(getCheck(report, 'no-negative-cash').status).toBe('PASS');
      });
    });

    it('FAILs when a money account is negative and no overdraft policy allows it', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const money = await createTestMoneyAccount(tx);
        const entry = await insertJournalEntry(tx, {
          entryType: 'TRANSFER',
          createdByFounderId: maruf.id,
        });
        await bypassTriggersForTest(tx);
        await tx.journalLine.create({
          data: {
            id: generateId(),
            journalEntryId: entry.id,
            accountId: bank.id,
            credit: '50.00',
            moneyAccountId: money.id,
          },
        });

        const report = await runLedgerVerification(tx);
        expect(getCheck(report, 'no-negative-cash').status).toBe('FAIL');
      });
    });

    it('WARNs (not FAILs) when negative but overdraft_allowed policy permits it', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const money = await createTestMoneyAccount(tx);
        await tx.policy.upsert({
          where: { key: 'overdraft_allowed' },
          update: { value: true },
          create: { key: 'overdraft_allowed', value: true },
        });
        const entry = await insertJournalEntry(tx, {
          entryType: 'TRANSFER',
          createdByFounderId: maruf.id,
        });
        await bypassTriggersForTest(tx);
        await tx.journalLine.create({
          data: {
            id: generateId(),
            journalEntryId: entry.id,
            accountId: bank.id,
            credit: '50.00',
            moneyAccountId: money.id,
          },
        });

        const report = await runLedgerVerification(tx);
        expect(getCheck(report, 'no-negative-cash').status).toBe('WARNING');
      });
    });
  });

  describe('runLedgerVerification aggregate status', () => {
    it('is FAIL overall when any single check fails', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const revenue = await getSeededAccount(tx, '4100');
        const entry = await insertJournalEntry(tx, {
          entryType: 'REVENUE',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: bank.id,
          debit: '100.00',
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: revenue.id,
          credit: '90.00',
        });

        const report = await runLedgerVerification(tx);
        expect(report.summary.overallStatus).toBe('FAIL');
        expect(report.summary.fail).toBeGreaterThanOrEqual(1);
      });
    });

    it('is PASS overall for a fully clean, self-consistent state', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const capital = await getSeededAccount(tx, '3100');
        const money = await createTestMoneyAccount(tx);
        const entry = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: bank.id,
          debit: '100.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: capital.id,
          credit: '100.00',
        });

        const report = await runLedgerVerification(tx);
        expect(report.summary.overallStatus).toBe('PASS');
      });
    });
  });
});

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

  /**
   * REPLACES the tests for `money-account-balances-consistent`, a check
   * that could not fail. It compared a Prisma aggregate against a raw SQL
   * SUM over the same rows of the same table, so it had a PASS test and no
   * FAIL test — not an oversight, because no corruption could have driven
   * it to FAIL. See the check's own header for the full account.
   *
   * INV-10 asks a question with two genuinely independent answers: cash as
   * the General Ledger records it (lines on a CASH/BANK/MOBILE_WALLET
   * account) and cash as the Money Locations record it (lines carrying a
   * `money_account_id`). Both halves below manufacture money that exists on
   * one view and not the other.
   */
  describe('cash-ties-to-money-locations (INV-10)', () => {
    it('PASSes when every cash line is attributed to a money location', async () => {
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
          founderId: maruf.id,
        });

        const report = await runLedgerVerification(tx);
        const check = getCheck(report, 'cash-ties-to-money-locations');
        expect(check.status, check.message).toBe('PASS');
      });
    });

    it('FAILs on cash in the General Ledger that sits in no money location', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const capital = await getSeededAccount(tx, '3100');
        await bypassTriggersForTest(tx);
        const entry = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        // Balanced, so BR-01 and INV-03 are both satisfied — the ONLY thing
        // wrong is that 4,000 of bank money is attributable to no physical
        // money location. The Balance Sheet reports it as cash; the
        // founder's "where is my money" screen cannot see it; and BR-19's
        // negative-balance floor is enforced against a location this money
        // never entered.
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: bank.id,
          debit: '4000.00',
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: capital.id,
          credit: '4000.00',
          founderId: maruf.id,
        });

        const report = await runLedgerVerification(tx);
        const check = getCheck(report, 'cash-ties-to-money-locations');
        expect(check.status).toBe('FAIL');
        expect(check.message).toMatch(/attributed to no money location/);
        expect(check.message).toContain('1100');
      });
    });

    it('FAILs on a money location holding money no cash account reports', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        // 6100 Facilities is an EXPENSE account, not a cash account. A line
        // that names a money location while posting here puts money into a
        // location that no Balance Sheet cash line will ever account for —
        // the mirror image of the case above, and the reason this check
        // tests set equality rather than just one direction.
        const expense = await getSeededAccount(tx, '6100');
        const bank = await getSeededAccount(tx, '1100');
        const money = await createTestMoneyAccount(tx);
        await bypassTriggersForTest(tx);
        const entry = await insertJournalEntry(tx, {
          entryType: 'EXPENSE',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: expense.id,
          debit: '700.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: bank.id,
          credit: '700.00',
          moneyAccountId: money.id,
        });

        const report = await runLedgerVerification(tx);
        const check = getCheck(report, 'cash-ties-to-money-locations');
        expect(check.status).toBe('FAIL');
        expect(check.message).toMatch(/name a money location while posting to a non-cash account/);
        expect(check.message).toContain('6100');
      });
    });
  });

  /**
   * REPLACES the tests for `founder-equity-consistent`. That check's only
   * reachable FAIL was a guard clause counting founders, so its one FAIL
   * test exercised the founder count and never reached the equity
   * comparison — which was itself an aggregate-versus-raw-SQL tautology
   * over the same rows.
   *
   * The two-founder hard failure is GONE (TR-VER-03): it failed the entire
   * nightly run for any business that did not have exactly two owners, and
   * the test that pinned it is deliberately not replaced. A one-owner or
   * three-owner business has a perfectly checkable ledger, and a
   * verification engine may not refuse the books for having the wrong
   * number of owners.
   */
  describe('owner-attribution-consistent', () => {
    it('PASSes on the seeded chart', async () => {
      await withRollback(async (tx) => {
        const report = await runLedgerVerification(tx);
        const check = getCheck(report, 'owner-attribution-consistent');
        expect(check.status, check.message).toBe('PASS');
      });
    });

    it('does NOT fail merely because the business has a number of owners other than two (TR-VER-03)', async () => {
      await withRollback(async (tx) => {
        // The removed guard failed the WHOLE nightly verification run here,
        // citing Architecture SEC-01 — a two-founder assumption leaking out
        // of the product's own history into a general integrity engine. A
        // third owner is a business fact, not a corrupt ledger.
        await tx.founder.create({
          data: { id: generateId(), name: `Third Owner ${generateId()}` },
        });

        const report = await runLedgerVerification(tx);
        const check = getCheck(report, 'owner-attribution-consistent');
        expect(check.status, check.message).toBe('PASS');
        expect(report.checks.every((c) => c.id !== 'founder-equity-consistent')).toBe(true);
      });
    });

    it("FAILs when a line credits one owner while posting to another owner's account", async () => {
      await withRollback(async (tx) => {
        const { maruf, mohiuddin } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        // 3100 is Maruf's Capital account.
        const marufCapital = await getSeededAccount(tx, '3100');
        const money = await createTestMoneyAccount(tx);
        await bypassTriggersForTest(tx);
        const entry = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: bank.id,
          debit: '9000.00',
          moneyAccountId: money.id,
        });
        // ...credited to Maruf's account but TAGGED to Mohiuddin. The
        // ledger balances and every other check passes. What breaks is that
        // an account-scoped read of this posting credits Maruf and an
        // owner-scoped read credits Mohiuddin — two screens in this product
        // reporting different people's equity from one posting. The
        // `founder_id` column exists so owner-scoped queries can skip the
        // join, which is exactly why nothing else would notice.
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: marufCapital.id,
          credit: '9000.00',
          founderId: mohiuddin.id,
        });

        const report = await runLedgerVerification(tx);
        const check = getCheck(report, 'owner-attribution-consistent');
        expect(check.status).toBe('FAIL');
        expect(check.message).toMatch(/name one owner while posting to another owner's account/);
        expect(check.message).toContain('3100');
      });
    });

    it("FAILs when a line on an owner's account carries no owner at all", async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const marufCapital = await getSeededAccount(tx, '3100');
        const money = await createTestMoneyAccount(tx);
        await bypassTriggersForTest(tx);
        const entry = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: bank.id,
          debit: '3000.00',
          moneyAccountId: money.id,
        });
        // No founderId. The money is in Maruf's capital account and every
        // owner-scoped query omits it — his own equity screen is short by
        // 3,000 while the Balance Sheet's equity total is correct.
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: marufCapital.id,
          credit: '3000.00',
        });

        const report = await runLedgerVerification(tx);
        const check = getCheck(report, 'owner-attribution-consistent');
        expect(check.status).toBe('FAIL');
        expect(check.message).toMatch(/carry no owner/);
        expect(check.message).toContain('3100');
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

    // Replaces an earlier test that asserted a WARNING when an
    // `overdraft_allowed` policy was true. That policy is not seeded and
    // has no writer anywhere in the application (PolicyRepository is
    // read-only), so the branch it covered was unreachable outside this
    // test — and BR-19 is explicit that V1 has no overdraft concept. The
    // branch is gone; what remains worth asserting is that its removal
    // holds, i.e. that a hand-inserted policy row cannot quietly turn a
    // BR-19 violation into a warning.
    it('still FAILs when a stray overdraft_allowed policy row exists (BR-19: V1 has no overdraft)', async () => {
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
        expect(getCheck(report, 'no-negative-cash').status).toBe('FAIL');
      });
    });
  });

  describe('no-postings-into-locked-periods (INV-14)', () => {
    /** The seeded statutory period covers this date. */
    const INSIDE = new Date('2026-08-17');

    it('PASSes when nothing was written into a period after it was sealed', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);

        // Post FIRST, then lock. This is the legitimate ordering, and the
        // one a naive "are there entries inside a locked period?" check
        // would wrongly flag — entries posted before a lock belong there.
        const entry = await insertJournalEntry(tx, {
          entryType: 'EXPENSE',
          entryDate: INSIDE,
          createdByFounderId: maruf.id,
        });
        expect(entry.id).toBeTruthy();

        await tx.fiscalPeriod.updateMany({
          where: { periodStart: { lte: INSIDE }, periodEnd: { gte: INSIDE } },
          // Locked a full day AFTER the entry was written.
          data: { status: 'LOCKED', lockedAt: new Date(Date.now() + 86_400_000) },
        });

        const report = await runLedgerVerification(tx);
        expect(getCheck(report, 'no-postings-into-locked-periods').status).toBe('PASS');
      });
    });

    it('FAILs when an entry was written into a period AFTER it was locked', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);

        // Seal the period first, backdating lockedAt so any entry written
        // now is unambiguously later than the lock.
        await tx.fiscalPeriod.updateMany({
          where: { periodStart: { lte: INSIDE }, periodEnd: { gte: INSIDE } },
          data: { status: 'LOCKED', lockedAt: new Date('2020-01-01T00:00:00Z') },
        });

        // Trigger 10 exists precisely to make this impossible, so the only
        // way to manufacture the corrupt state is to disable it — the same
        // technique every other check's failure test uses (TR-VER-02: every
        // check must be PROVABLY able to fail, or it is decoration).
        await bypassTriggersForTest(tx);

        await insertJournalEntry(tx, {
          entryType: 'EXPENSE',
          entryDate: INSIDE,
          createdByFounderId: maruf.id,
        });

        const report = await runLedgerVerification(tx);
        const check = getCheck(report, 'no-postings-into-locked-periods');
        expect(check.status).toBe('FAIL');
        expect(check.message).toMatch(/AFTER it was sealed/i);
      });
    });

    it('ignores a locked period that has no lockedAt timestamp', async () => {
      // Without a lockedAt there is no instant to compare against, so the
      // check cannot conclude anything and must not guess. Asserted so a
      // future change that starts treating NULL as "locked forever" — which
      // would flag every historical entry — fails here.
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        await tx.fiscalPeriod.updateMany({
          where: { periodStart: { lte: INSIDE }, periodEnd: { gte: INSIDE } },
          data: { status: 'LOCKED', lockedAt: null },
        });
        await bypassTriggersForTest(tx);
        await insertJournalEntry(tx, {
          entryType: 'EXPENSE',
          entryDate: INSIDE,
          createdByFounderId: maruf.id,
        });

        const report = await runLedgerVerification(tx);
        expect(getCheck(report, 'no-postings-into-locked-periods').status).toBe('PASS');
      });
    });
  });

  describe('system-wide-debits-equal-credits', () => {
    it('PASSes when every debit posted is matched by a credit', async () => {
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
          debit: '750.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: capital.id,
          credit: '750.00',
        });

        const report = await runLedgerVerification(tx);
        expect(getCheck(report, 'system-wide-debits-equal-credits').status).toBe('PASS');
      });
    });

    it('FAILs when the ledger-wide totals diverge (deferred Trigger 1 has not yet fired)', async () => {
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
          debit: '400.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: entry.id,
          accountId: revenue.id,
          credit: '325.00',
        });
        // Same reasoning as the journal-entries-balanced FAIL case above:
        // Trigger 1 only fires at COMMIT, so this 75.00 hole is genuinely
        // sitting in journal_lines for the engine to find.

        const report = await runLedgerVerification(tx);
        const check = getCheck(report, 'system-wide-debits-equal-credits');
        expect(check.status).toBe('FAIL');
        expect(check.message).toMatch(/off by 75\.00/);
      });
    });

    it('FAILs on an imbalance the per-entry check structurally cannot see', async () => {
      await withRollback(async (tx) => {
        const bank = await getSeededAccount(tx, '1100');
        await bypassTriggersForTest(tx);
        // A line whose journal_entry_id resolves to nothing joins to no
        // group in check 1's GROUP BY, so check 1 keeps reporting PASS
        // while 125.00 of debit sits in the table unmatched. This is the
        // exact case that makes INV-03 worth asserting on its own rather
        // than inferring it from "every entry balances".
        await tx.journalLine.create({
          data: {
            id: generateId(),
            journalEntryId: generateId(),
            accountId: bank.id,
            debit: '125.00',
          },
        });

        const report = await runLedgerVerification(tx);
        expect(getCheck(report, 'journal-entries-balanced').status).toBe('PASS');
        const check = getCheck(report, 'system-wide-debits-equal-credits');
        expect(check.status).toBe('FAIL');
        expect(check.message).toMatch(/off by 125\.00/);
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
          // 3100 is an OWNER-SCOPED account (`accounts.founder_id` is set),
          // so the line has to name the owner too. This fixture omitted it
          // and still called itself "fully clean" — which it was not, and
          // which nothing noticed until `owner-attribution-consistent`
          // started asking. Without it, every owner-scoped read — the
          // founder equity statement above all — silently leaves this 100.00
          // out while the trial balance still shows it, so the books balance
          // and an owner's own equity is understated.
          founderId: maruf.id,
        });

        const report = await runLedgerVerification(tx);
        expect(report.summary.overallStatus).toBe('PASS');
      });
    });
  });
});

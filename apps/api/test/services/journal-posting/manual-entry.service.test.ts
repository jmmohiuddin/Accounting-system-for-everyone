import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import type { AppError } from '../../../src/errors/AppError.js';
import { generateId } from '../../../src/lib/id.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { ManualJournalEntryServiceImpl } from '../../../src/services/journal-posting/manual-entry.service.js';
import { captureError, expectUserFacingError } from '../../helpers/assert-error-copy.js';
import {
  checkDeferredConstraintsNow,
  createTestMoneyAccount,
  getFounderEquityAccounts,
  getSeededAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';
import { txRepositories } from '../../helpers/tx-repositories.js';

/**
 * FR-40 — the manual, multi-line entry, against a live database.
 *
 * ── Why every database rule is re-proved HERE ───────────────────────────
 *
 * Each of the triggers below already has its own dedicated suite in
 * test/triggers/, and those suites prove the trigger works. They do not
 * prove it works *on this path*, and this is the one path where that is a
 * live question rather than a formality: every other posting route builds
 * its lines from a fixed shape the engine controls, so a rule can only be
 * escaped by a bug in the engine. This route posts whatever the caller
 * wrote. If a general-purpose endpoint is ever going to be the place where
 * a rule is not exercised, this is it — so each rule is driven to REFUSE an
 * entry submitted through this service, not merely asserted to exist.
 *
 * ── R-06: hand-computed debits and credits, whole line arrays ───────────
 *
 * The success cases assert the complete line array — account, side, amount,
 * money location, owner, in order — against a figure worked out by hand in
 * the comment above it. Asserting account ids alone would survive a
 * debit/credit swap, which is the exact defect a manual-entry route is most
 * able to introduce and least able to detect.
 */

const dbAvailable = await isLiveDatabaseAvailable();

/** Every collaborator bound to the test's own open transaction, so the
 * whole path — account lookups, money-location lookups, and the posting
 * service's unit of work — rolls back with it. */
function serviceFor(tx: Prisma.TransactionClient) {
  const repos = txRepositories(tx);
  return {
    manual: new ManualJournalEntryServiceImpl(
      repos.accounts,
      repos.moneyAccounts,
      new JournalPostingServiceImpl(repos.unitOfWork),
    ),
    posting: new JournalPostingServiceImpl(repos.unitOfWork),
  };
}

/** The exact shape asserted against a hand-computed expectation: which
 * account, which SIDE, how much, and who/where it is attributed to. */
function lineShape(line: {
  accountId: string;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
  moneyAccountId: string | null;
  founderId: string | null;
}) {
  return {
    accountId: line.accountId,
    debit: line.debit.toFixed(2),
    credit: line.credit.toFixed(2),
    moneyAccountId: line.moneyAccountId,
    founderId: line.founderId,
  };
}

describe.skipIf(!dbAvailable)('Manual journal entry — FR-40 (live database)', () => {
  // ── The happy path, asserted line by line ──────────────────────────────

  it('posts a three-line compound entry with the exact debits and credits asked for', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const bankGl = await getSeededAccount(tx, '1100'); // BANK role
      const facilities = await getSeededAccount(tx, '6100'); // EXPENSE
      const prepayments = await getSeededAccount(tx, '1300'); // ASSET
      const bank = await createTestMoneyAccount(tx);

      // Fund the money location first — the floor in Trigger 3 applies to
      // this path too and is proved separately below; here it must not be
      // what makes or breaks the assertion.
      await manual.post({
        reason: 'Opening float for the compound-entry test',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGl.id, debit: '2000.00', moneyAccountId: bank.id },
          { accountId: prepayments.id, credit: '2000.00' },
        ],
      });

      /*
       * A year of rent paid up front, ৳1,200.00, of which ৳300.00 belongs to
       * this period and ৳900.00 does not. Worked out by hand:
       *
       *   Facilities (expense)   DEBIT    300.00
       *   Prepayments (asset)    DEBIT    900.00
       *   Bank                            CREDIT  1,200.00
       *                          ───────  ────────
       *                          1,200.00 1,200.00
       *
       * There is no fixed-shape action in this product that can record it:
       * "expense" posts exactly one category against one money location.
       */
      const entry = await manual.post({
        entryDate: new Date('2026-08-17'),
        reason: 'Annual rent paid up front, split across periods',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: facilities.id, debit: '300.00' },
          { accountId: prepayments.id, debit: '900.00' },
          { accountId: bankGl.id, credit: '1200.00', moneyAccountId: bank.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      expect(entry.lines.map(lineShape)).toEqual([
        {
          accountId: facilities.id,
          debit: '300.00',
          credit: '0.00',
          moneyAccountId: null,
          founderId: null,
        },
        {
          accountId: prepayments.id,
          debit: '900.00',
          credit: '0.00',
          moneyAccountId: null,
          founderId: null,
        },
        {
          accountId: bankGl.id,
          debit: '0.00',
          credit: '1200.00',
          moneyAccountId: bank.id,
          founderId: null,
        },
      ]);
      expect(entry.referenceNumber).toMatch(/^JE-\d{4}-\d{6}$/);
      expect(entry.reason).toBe('Annual rent paid up front, split across periods');
      expect(entry.createdByFounderId).toBe(maruf.id);
    });
  });

  it('records the acting founder from the caller, not from any line', async () => {
    await withRollback(async (tx) => {
      const { maruf, mohiuddin } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const facilities = await getSeededAccount(tx, '6100');
      const payables = await getSeededAccount(tx, '2100');

      const entry = await manual.post({
        reason: 'Accrue an unbilled cost',
        createdByFounderId: mohiuddin.id,
        lines: [
          { accountId: facilities.id, debit: '75.00' },
          { accountId: payables.id, credit: '75.00' },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      expect(entry.createdByFounderId).toBe(mohiuddin.id);
      expect(entry.createdByFounderId).not.toBe(maruf.id);
    });
  });

  // ── Trigger 1 — Journal Balance (BR-01) ────────────────────────────────

  it('refuses an unbalanced entry (BR-01) and writes nothing', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const facilities = await getSeededAccount(tx, '6100');
      const payables = await getSeededAccount(tx, '2100');

      // 300 + 900 debited, 1,100 credited — ৳100.00 apart.
      const error = await captureError(
        manual.post({
          reason: 'Deliberately unbalanced',
          createdByFounderId: maruf.id,
          lines: [
            { accountId: facilities.id, debit: '300.00' },
            { accountId: facilities.id, debit: '900.00' },
            { accountId: payables.id, credit: '1100.00' },
          ],
        }),
      );

      expectUserFacingError(error, {
        code: 'VALIDATION_ERROR',
        rule: 'BR-01',
        // It has to hand the user both totals and the gap, or they cannot
        // find which line is wrong.
        mentions: ['৳ 1,200', '৳ 1,100', '৳ 100 apart'],
      });

      await checkDeferredConstraintsNow(tx);
      expect(await tx.journalEntry.count({ where: { createdByFounderId: maruf.id } })).toBe(0);
    });
  });

  it('lets Trigger 1 have the last word when the service check and the database disagree', async () => {
    /*
     * The service's own balance check would otherwise be the only thing this
     * suite could see, and a check in application code protects only the
     * callers that go through it. This drives the two apart on purpose:
     *
     *   0.005 DEBIT + 0.005 DEBIT  vs  0.01 CREDIT
     *
     * `validateLines` sums at full decimal precision and gets 0.010 == 0.01,
     * so it accepts. `journal_lines.debit` is NUMERIC(18,2), so PostgreSQL
     * stores 0.01 and 0.01 and Trigger 1 sums 0.02 against 0.01 — and
     * refuses. The error therefore arrives from the DATABASE
     * (JournalNotBalancedError, mapped from ERRCODE P0001), not from the
     * service, which is exactly the fact worth pinning: on this path BR-01
     * is enforced by the ledger itself.
     *
     * Sub-paisa amounts are rejected by the route's own schema, so this
     * state is only reachable from a direct service caller — which is the
     * point. It is the second caller, the import, the migration script,
     * that a service-only check would fail to protect.
     */
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const facilities = await getSeededAccount(tx, '6100');
      const payables = await getSeededAccount(tx, '2100');

      const error = await captureError(
        manual.post({
          reason: 'Balanced at full precision, not at two decimal places',
          createdByFounderId: maruf.id,
          lines: [
            { accountId: facilities.id, debit: '0.005' },
            { accountId: facilities.id, debit: '0.005' },
            { accountId: payables.id, credit: '0.01' },
          ],
        }),
      );

      // Asserted on the class, not with `expectUserFacingError`: this
      // message is the trigger's own text, which LedgerErrors.ts
      // deliberately surfaces unchanged for the eight codes it does not
      // translate.
      expect((error as Error).name).toBe('JournalNotBalancedError');
      expect((error as Error).message).toMatch(/BR-01 violation/);
      expect((error as Error).message).toMatch(/debits 0\.02 != credits 0\.01/);
    });
  });

  // ── V-01 — the minimum-line rule ───────────────────────────────────────

  it('refuses a one-line entry (V-01) and writes nothing', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const facilities = await getSeededAccount(tx, '6100');

      const error = await captureError(
        manual.post({
          reason: 'Half a record',
          createdByFounderId: maruf.id,
          lines: [{ accountId: facilities.id, debit: '10.00' }],
        }),
      );

      expectUserFacingError(error, {
        code: 'VALIDATION_ERROR',
        rule: 'V-01',
        mentions: ['only one line', 'at least two'],
      });

      await checkDeferredConstraintsNow(tx);
      expect(await tx.journalEntry.count({ where: { createdByFounderId: maruf.id } })).toBe(0);
    });
  });

  it('refuses an empty entry (V-01)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);

      const error = await captureError(
        manual.post({ reason: 'Nothing at all', createdByFounderId: maruf.id, lines: [] }),
      );

      expectUserFacingError(error, {
        code: 'VALIDATION_ERROR',
        rule: 'V-01',
        mentions: ['no lines'],
      });
    });
  });

  // ── Trigger 3(a) — the Money Location floor (BR-19) ────────────────────

  it('refuses an entry that would take a money location below zero (BR-19)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const bankGl = await getSeededAccount(tx, '1100');
      const facilities = await getSeededAccount(tx, '6100');
      const bank = await createTestMoneyAccount(tx, { name: 'Empty Bank' });

      // The money location holds nothing; ৳500.00 cannot leave it.
      const error = await captureError(
        manual.post({
          reason: 'Spend money that is not there',
          createdByFounderId: maruf.id,
          lines: [
            { accountId: facilities.id, debit: '500.00' },
            { accountId: bankGl.id, credit: '500.00', moneyAccountId: bank.id },
          ],
        }),
      );

      // BR-19 is the one trigger code translated into plain language
      // (LedgerErrors.buildNegativeMoneyLocationError), so unlike the other
      // trigger-sourced errors below it is safe to show verbatim.
      expectUserFacingError(error, { rule: 'BR-19' });
      // Nothing is asserted about the tables afterwards: a trigger raising
      // inside the transaction leaves it ABORTED, so any further query in
      // this test would fail with 25P02 rather than answer the question.
      // That the write did not survive is guaranteed by the same rollback.
    });
  });

  it('accepts the same spend once the money location actually holds the money', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const bankGl = await getSeededAccount(tx, '1100');
      const facilities = await getSeededAccount(tx, '6100');
      const otherIncome = await getSeededAccount(tx, '7200');
      const bank = await createTestMoneyAccount(tx, { name: 'Funded Bank' });

      await manual.post({
        reason: 'Money arriving',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGl.id, debit: '500.00', moneyAccountId: bank.id },
          { accountId: otherIncome.id, credit: '500.00' },
        ],
      });

      const spend = await manual.post({
        reason: 'Money leaving',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: facilities.id, debit: '500.00' },
          { accountId: bankGl.id, credit: '500.00', moneyAccountId: bank.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      expect(spend.lines.map(lineShape)).toEqual([
        {
          accountId: facilities.id,
          debit: '500.00',
          credit: '0.00',
          moneyAccountId: null,
          founderId: null,
        },
        {
          accountId: bankGl.id,
          debit: '0.00',
          credit: '500.00',
          moneyAccountId: bank.id,
          founderId: null,
        },
      ]);
    });
  });

  // ── Trigger 2 — the Equity Change Rule (BR-24) ─────────────────────────

  it('posts an equity-touching entry under a type the allow-list admits', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const { capital } = await getFounderEquityAccounts(tx, maruf.id);
      const retained = await getSeededAccount(tx, '3300');

      /*
       * A reclassification between two equity accounts, ৳2,500.00:
       *
       *   Retained Earnings   DEBIT   2,500.00
       *   Owner's Capital             CREDIT  2,500.00
       *
       * Both lines land on EQUITY accounts, so Trigger 2 inspects both and
       * admits them only because the entry type is on its six-member list.
       */
      const entry = await manual.post({
        reason: "Reclassify reserve to the owner's capital by agreement",
        createdByFounderId: maruf.id,
        lines: [
          { accountId: retained.id, debit: '2500.00' },
          { accountId: capital.id, credit: '2500.00', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      // Its OWN type, not a borrowed one. Before 20260817150000 this
      // posted as FORMAL_EQUITY_ADJUSTMENT, which mislabelled every manual
      // entry that touched no equity at all — permanently, because the
      // journal is immutable.
      expect(entry.entryType).toBe('MANUAL_JOURNAL');
      expect(entry.lines.map(lineShape)).toEqual([
        {
          accountId: retained.id,
          debit: '2500.00',
          credit: '0.00',
          moneyAccountId: null,
          founderId: null,
        },
        {
          accountId: capital.id,
          debit: '0.00',
          credit: '2500.00',
          moneyAccountId: null,
          founderId: maruf.id,
        },
      ]);
    });
  });

  it('is admitted only by that type — the same lines under any other type are refused (BR-24)', async () => {
    // The chosen entry type is load-bearing, not incidental. Posting the
    // identical lines through the same gateway under a type that is NOT on
    // Trigger 2's list shows the door is shut and that
    // MANUAL_JOURNAL's membership of that list is what opens it.
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { posting } = serviceFor(tx);
      const { capital } = await getFounderEquityAccounts(tx, maruf.id);
      const retained = await getSeededAccount(tx, '3300');

      const error = await captureError(
        posting.post({
          entryType: 'EXPENSE',
          createdByFounderId: maruf.id,
          reason: 'Same lines, a type the allow-list does not admit',
          lines: [
            { accountId: retained.id, debit: '2500.00' },
            { accountId: capital.id, credit: '2500.00', founderId: maruf.id },
          ],
        }),
      );

      // The class, not the sentence: this is the trigger's own message,
      // which LedgerErrors.ts surfaces unchanged.
      expect((error as Error).name).toBe('EquityChangeRuleViolationError');
      expect((error as Error).message).toMatch(/BR-24 violation/);
      expect((error as AppError).statusCode).toBe(422);
    });
  });

  // ── Trigger 10 — the fiscal period lock (PL-01) ────────────────────────

  it('refuses an entry dated inside a locked fiscal period (PL-01)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const facilities = await getSeededAccount(tx, '6100');
      const payables = await getSeededAccount(tx, '2100');

      await tx.fiscalPeriod.create({
        data: {
          id: generateId(),
          periodStart: new Date('2019-01-01'),
          periodEnd: new Date('2019-12-31'),
          periodType: 'YEAR',
          status: 'LOCKED',
          lockedAt: new Date(),
          lockedByFounderId: maruf.id,
        },
      });

      const error = await captureError(
        manual.post({
          entryDate: new Date('2019-06-15'),
          reason: 'Backdated into a sealed period',
          createdByFounderId: maruf.id,
          lines: [
            { accountId: facilities.id, debit: '100.00' },
            { accountId: payables.id, credit: '100.00' },
          ],
        }),
      );

      // Same reasoning as BR-24 above — the trigger's own text, asserted by
      // class and code rather than by sentence.
      expect((error as Error).name).toBe('FiscalPeriodLockedError');
      expect((error as Error).message).toMatch(/PL-01 violation/);
      expect((error as AppError).statusCode).toBe(422);
    });
  });

  it('accepts the same entry dated outside that locked period', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const facilities = await getSeededAccount(tx, '6100');
      const payables = await getSeededAccount(tx, '2100');

      await tx.fiscalPeriod.create({
        data: {
          id: generateId(),
          periodStart: new Date('2019-01-01'),
          periodEnd: new Date('2019-12-31'),
          periodType: 'YEAR',
          status: 'LOCKED',
          lockedAt: new Date(),
          lockedByFounderId: maruf.id,
        },
      });

      const entry = await manual.post({
        entryDate: new Date('2020-01-02'),
        reason: 'One day after the sealed period ends',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: facilities.id, debit: '100.00' },
          { accountId: payables.id, credit: '100.00' },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      expect(entry.lines.map(lineShape)).toEqual([
        {
          accountId: facilities.id,
          debit: '100.00',
          credit: '0.00',
          moneyAccountId: null,
          founderId: null,
        },
        {
          accountId: payables.id,
          debit: '0.00',
          credit: '100.00',
          moneyAccountId: null,
          founderId: null,
        },
      ]);
    });
  });

  // ── INV-06 — owner attribution ─────────────────────────────────────────

  it("refuses a line on an owner's account that names no owner, naming the line (INV-06)", async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const { capital } = await getFounderEquityAccounts(tx, maruf.id);
      const retained = await getSeededAccount(tx, '3300');

      const error = await captureError(
        manual.post({
          reason: "Credit an owner's capital without saying whose",
          createdByFounderId: maruf.id,
          lines: [
            { accountId: retained.id, debit: '2500.00' },
            // The owner is missing. The books would balance and the owner's
            // capital would read ৳2,500.00 low, silently.
            { accountId: capital.id, credit: '2500.00' },
          ],
        }),
      );

      expectUserFacingError(error, {
        code: 'VALIDATION_ERROR',
        rule: 'INV-06',
        details: { line: 2, accountId: capital.id, expectedFounderId: maruf.id },
        mentions: ['Line 2'],
      });
      expect(await tx.journalEntry.count({ where: { createdByFounderId: maruf.id } })).toBe(0);
    });
  });

  it("refuses a line that names one owner while posting to another owner's account (INV-06)", async () => {
    await withRollback(async (tx) => {
      const { maruf, mohiuddin } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const { capital } = await getFounderEquityAccounts(tx, maruf.id);
      const retained = await getSeededAccount(tx, '3300');

      const error = await captureError(
        manual.post({
          reason: 'Two columns naming two different people',
          createdByFounderId: maruf.id,
          lines: [
            { accountId: retained.id, debit: '2500.00' },
            { accountId: capital.id, credit: '2500.00', founderId: mohiuddin.id },
          ],
        }),
      );

      expectUserFacingError(error, {
        code: 'VALIDATION_ERROR',
        rule: 'INV-06',
        details: { line: 2, expectedFounderId: maruf.id },
        mentions: ['Line 2'],
      });
    });
  });

  it('refuses a line that names an owner on an account that belongs to nobody (INV-06)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const facilities = await getSeededAccount(tx, '6100');
      const payables = await getSeededAccount(tx, '2100');

      const error = await captureError(
        manual.post({
          reason: 'Tag a business cost to a person',
          createdByFounderId: maruf.id,
          lines: [
            { accountId: facilities.id, debit: '100.00', founderId: maruf.id },
            { accountId: payables.id, credit: '100.00' },
          ],
        }),
      );

      expectUserFacingError(error, {
        code: 'VALIDATION_ERROR',
        rule: 'INV-06',
        details: { line: 1, expectedFounderId: null },
        mentions: ['Line 1'],
      });
    });
  });

  it('leaves the owner-attribution verification check with nothing to report on what it accepts', async () => {
    // The rejections above prove the rule fires. This proves the rule is
    // the RIGHT one: the rows a successful owner-scoped manual entry
    // creates are run through the verification engine's own two queries
    // (`owner-attribution-consistent`, ledger-verification.ts) and neither
    // returns them.
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const { capital, profitShare } = await getFounderEquityAccounts(tx, maruf.id);

      const entry = await manual.post({
        reason: "Move an owner's profit share into their capital",
        createdByFounderId: maruf.id,
        lines: [
          { accountId: profitShare.id, debit: '1000.00', founderId: maruf.id },
          { accountId: capital.id, credit: '1000.00', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const inconsistent = await tx.$queryRaw<{ line_id: string }[]>`
        SELECT jl.id AS line_id
          FROM journal_lines jl
          JOIN accounts a ON a.id = jl.account_id
         WHERE jl.journal_entry_id = ${entry.id}::uuid
           AND (
                 (jl.founder_id IS NOT NULL AND jl.founder_id IS DISTINCT FROM a.founder_id)
              OR (a.founder_id IS NOT NULL AND jl.founder_id IS NULL)
               )
      `;
      expect(inconsistent).toEqual([]);
    });
  });

  // ── INV-10 — cash lines and money locations name each other ────────────

  it('refuses a cash line that names no money location (INV-10)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const bankGl = await getSeededAccount(tx, '1100');
      const otherIncome = await getSeededAccount(tx, '7200');

      const error = await captureError(
        manual.post({
          reason: 'Money arriving nowhere in particular',
          createdByFounderId: maruf.id,
          lines: [
            { accountId: bankGl.id, debit: '500.00' },
            { accountId: otherIncome.id, credit: '500.00' },
          ],
        }),
      );

      expectUserFacingError(error, {
        code: 'VALIDATION_ERROR',
        rule: 'INV-10',
        details: { line: 1, accountId: bankGl.id },
        mentions: ['Line 1'],
      });
    });
  });

  it('refuses a non-cash line that names a money location (INV-10)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const facilities = await getSeededAccount(tx, '6100');
      const payables = await getSeededAccount(tx, '2100');
      const bank = await createTestMoneyAccount(tx);

      const error = await captureError(
        manual.post({
          reason: 'A cost pretending to be cash',
          createdByFounderId: maruf.id,
          lines: [
            { accountId: facilities.id, debit: '100.00', moneyAccountId: bank.id },
            { accountId: payables.id, credit: '100.00' },
          ],
        }),
      );

      expectUserFacingError(error, {
        code: 'VALIDATION_ERROR',
        rule: 'INV-10',
        details: { line: 1, accountId: facilities.id },
        mentions: ['Line 1'],
      });
    });
  });

  it('refuses an unknown money location with a 400 rather than a database failure', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const bankGl = await getSeededAccount(tx, '1100');
      const otherIncome = await getSeededAccount(tx, '7200');

      const error = await captureError(
        manual.post({
          reason: 'A money location that was never created',
          createdByFounderId: maruf.id,
          lines: [
            {
              accountId: bankGl.id,
              debit: '500.00',
              moneyAccountId: '00000000-0000-0000-0000-000000000000',
            },
            { accountId: otherIncome.id, credit: '500.00' },
          ],
        }),
      );

      expectUserFacingError(error, { code: 'VALIDATION_ERROR', statusCode: 400 });
    });
  });

  // ── Accounts that cannot receive a posting ─────────────────────────────

  it('refuses an unknown account with a 400 rather than a database failure', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const { manual } = serviceFor(tx);
      const payables = await getSeededAccount(tx, '2100');

      const error = await captureError(
        manual.post({
          reason: 'An account that was never created',
          createdByFounderId: maruf.id,
          lines: [
            { accountId: '00000000-0000-0000-0000-000000000000', debit: '100.00' },
            { accountId: payables.id, credit: '100.00' },
          ],
        }),
      );

      expectUserFacingError(error, {
        code: 'VALIDATION_ERROR',
        statusCode: 400,
        mentions: ['Line 1'],
      });
    });
  });

  it('refuses a retired account', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const repos = txRepositories(tx);
      const { manual } = serviceFor(tx);
      const marketing = await getSeededAccount(tx, '6300');
      const payables = await getSeededAccount(tx, '2100');
      await repos.accounts.archive(marketing.id);

      const error = await captureError(
        manual.post({
          reason: 'Charge a retired category',
          createdByFounderId: maruf.id,
          lines: [
            { accountId: marketing.id, debit: '100.00' },
            { accountId: payables.id, credit: '100.00' },
          ],
        }),
      );

      expectUserFacingError(error, {
        code: 'VALIDATION_ERROR',
        mentions: ['Line 1', 'retired'],
      });
    });
  });
});

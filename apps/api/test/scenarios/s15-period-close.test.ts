import { describe, expect, it } from 'vitest';
import {
  createTestMoneyAccount,
  getSeededFounders,
  insertJournalEntry,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';
import {
  createMonthlyPeriod,
  makeCloseService,
  recordingEvents,
} from '../services/close-service/close-fixture.js';
import {
  IN_SEPTEMBER,
  SEPTEMBER_END,
  SEPTEMBER_START,
  post,
  seedSeptemberLedger,
  septemberMovement,
  settleReviewSteps,
} from '../services/close-service/september-ledger.js';
import { runLedgerVerification } from '../../src/verification/ledger-verification.js';

/**
 * SCENARIO S-15 — Period close: closing entries, post-close verification,
 * lock, and reopen (Document 3 §13.2).
 *
 * Every figure is hand-computed and written out here before the code runs,
 * so a wrong implementation cannot make the test agree with it. The ledger
 * itself is built by test/services/close-service/september-ledger.ts:
 *
 *   September 2026 (a MONTHLY period nested inside the seeded statutory year)
 *
 *   Revenue      4100 Project Revenue          credit   300,000.00
 *                4200 Time & Materials         credit   100,000.00
 *                4910 Sales Returns (contra)    debit    25,000.00
 *                                              ------------------
 *                Net revenue, credit-normal              375,000.00
 *
 *   Expenses     5100 Salaries                  debit   150,000.00
 *                6100 Facilities                debit    45,000.00
 *                6300 Marketing                 debit    30,000.00
 *                                              ------------------
 *                Total expense, debit-normal             225,000.00
 *
 *   NET INCOME = 375,000.00 − 225,000.00      =          150,000.00
 *
 *   Distribution 3110 Founder Profit Share (Maruf), withdrawn in September
 *                                             =           40,000.00
 *
 *   INV-09:  ΔRetained Earnings = Net Income − Distributions
 *                              = 150,000.00 − 40,000.00 = 110,000.00
 *
 * The distribution is NON-ZERO on purpose. With no distribution, INV-09 and
 * its inverted misstatement ("net income equals the change in retained
 * earnings less distributions") produce the identical number, so a
 * zero-distribution test proves nothing about the direction — and the
 * inverted form is exactly what an earlier draft of this project's own
 * documents said.
 *
 * The four closing entries this must produce, as explicit debits and
 * credits (arrow notation banned — FR-142):
 *
 *   1. DEBIT 4100 300,000.00, DEBIT 4200 100,000.00, CREDIT 4910 25,000.00,
 *      CREDIT 3900 Income Summary 375,000.00
 *   2. DEBIT 3900 225,000.00, CREDIT 5100 150,000.00, CREDIT 6100 45,000.00,
 *      CREDIT 6300 30,000.00
 *   3. DEBIT 3900 150,000.00, CREDIT 3300 Retained Earnings 150,000.00 (a profit)
 *   4. DEBIT 3300 40,000.00, CREDIT 3110 40,000.00
 *
 *   Income Summary: 375,000.00 credit − 225,000.00 debit − 150,000.00 debit = 0.00
 *   Retained Earnings: 150,000.00 credit − 40,000.00 debit = +110,000.00
 */

const dbAvailable = await isLiveDatabaseAvailable();

describe.runIf(dbAvailable)('S-15 — Period close (live database)', () => {
  it('closes September against hand-computed figures, zeroes every temporary account, clears Income Summary, and moves retained earnings by exactly net income less distributions', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const events = recordingEvents();
      const close = makeCloseService(tx, events);

      // ── Pre-close position, verified independently ───────────────────
      expect((await septemberMovement(tx, '4100')).toFixed(2)).toBe('300000.00');
      expect((await septemberMovement(tx, '4200')).toFixed(2)).toBe('100000.00');
      expect((await septemberMovement(tx, '4910')).toFixed(2)).toBe('-25000.00');
      expect((await septemberMovement(tx, '5100')).toFixed(2)).toBe('150000.00');
      expect((await septemberMovement(tx, '3110')).toFixed(2)).toBe('-40000.00');
      expect((await septemberMovement(tx, '3300')).toFixed(2)).toBe('0.00');

      // ── Start the close ──────────────────────────────────────────────
      const started = await close.startClose(period.id, marufId);
      expect(started.fiscalPeriod.status).toBe('CLOSING');
      expect(started.checklist.map((item) => item.itemKey)).toEqual([
        'RECONCILE_MONEY_LOCATIONS',
        'REVIEW_ADJUSTED_TRIAL_BALANCE',
        'REVIEW_STATEMENTS',
        'POST_CLOSING_ENTRIES',
        'LOCK_PERIOD',
      ]);

      await settleReviewSteps(close, period.id, marufId);

      // ── Post the closing entries ─────────────────────────────────────
      const result = await close.postClosingEntries(period.id, marufId);

      expect(result.plan.totalRevenue.toFixed(2)).toBe('375000.00');
      expect(result.plan.totalExpense.toFixed(2)).toBe('225000.00');
      expect(result.plan.netIncome.toFixed(2)).toBe('150000.00');
      expect(result.plan.totalDistributions.toFixed(2)).toBe('40000.00');

      expect(result.entries).toHaveLength(4);
      for (const entry of result.entries) {
        expect(entry.isClosing).toBe(true);
        expect(entry.entryDate.toISOString().slice(0, 10)).toBe('2026-09-30');
      }

      // The four entries, as explicit debits and credits.
      const byCode = async (entryIndex: number) => {
        const entry = result.entries[entryIndex]!;
        const rows = await Promise.all(
          entry.lines.map(async (line) => {
            const account = await tx.account.findUniqueOrThrow({ where: { id: line.accountId } });
            return {
              code: account.code,
              debit: line.debit.toFixed(2),
              credit: line.credit.toFixed(2),
            };
          }),
        );
        return rows;
      };

      expect(await byCode(0)).toEqual([
        { code: '4100', debit: '300000.00', credit: '0.00' },
        { code: '4200', debit: '100000.00', credit: '0.00' },
        { code: '4910', debit: '0.00', credit: '25000.00' },
        { code: '3900', debit: '0.00', credit: '375000.00' },
      ]);
      expect(await byCode(1)).toEqual([
        { code: '3900', debit: '225000.00', credit: '0.00' },
        { code: '5100', debit: '0.00', credit: '150000.00' },
        { code: '6100', debit: '0.00', credit: '45000.00' },
        { code: '6300', debit: '0.00', credit: '30000.00' },
      ]);
      expect(await byCode(2)).toEqual([
        { code: '3900', debit: '150000.00', credit: '0.00' },
        { code: '3300', debit: '0.00', credit: '150000.00' },
      ]);
      expect(await byCode(3)).toEqual([
        { code: '3300', debit: '40000.00', credit: '0.00' },
        { code: '3110', debit: '0.00', credit: '40000.00' },
      ]);

      // ── INV-15: every temporary account zero for the closed period ───
      for (const code of ['4100', '4200', '4910', '5100', '6100', '6300', '3110', '3210']) {
        expect((await septemberMovement(tx, code)).toFixed(2), `account ${code}`).toBe('0.00');
      }

      // ── Income Summary zero, asserted SEPARATELY (TR-CLO-01) ─────────
      // 3900 is typed EQUITY (TRD §4.3), so it sits outside the set INV-15
      // sweeps and the loop above would never have caught a leftover
      // balance in it. That is deliberate — it is the account the close
      // clears THROUGH, not one of the accounts being cleared — and it is
      // why the clearing balance gets its own assertion here.
      expect((await septemberMovement(tx, '3900')).toFixed(2)).toBe('0.00');

      // ── INV-09: ΔRE = Net Income − Distributions, exactly ────────────
      expect((await septemberMovement(tx, '3300')).toFixed(2)).toBe('110000.00');
      expect(result.verification.retainedEarningsChange).toBe('110000.00');
      expect(result.verification.netIncome).toBe('150000.00');
      expect(result.verification.distributions).toBe('40000.00');
      expect(result.verification.passed).toBe(true);
      expect(result.verification.checks.map((c) => c.id).sort()).toEqual([
        'income-summary-zero',
        'retained-earnings-roll-forward',
        'temporary-accounts-zero',
      ]);

      // Capital is NOT a temporary account and must be untouched.
      expect((await septemberMovement(tx, '3100')).toFixed(2)).toBe('500000.00');

      expect(result.fiscalPeriod.status).toBe('CLOSED');

      // ── Lock ─────────────────────────────────────────────────────────
      const locked = await close.lockPeriod(period.id, marufId);
      expect(locked.status).toBe('LOCKED');
      expect(locked.lockedAt).not.toBeNull();

      // ── The standing verification engine agrees, from raw SQL ────────
      const report = await runLedgerVerification(tx);
      const inv15 = report.checks.find((c) => c.id === 'temporary-accounts-zero-after-close');
      const inv09 = report.checks.find((c) => c.id === 'retained-earnings-roll-forward');
      expect(inv15?.status, inv15?.message).toBe('PASS');
      expect(inv09?.status, inv09?.message).toBe('PASS');

      expect(events.events.map((e) => e.eventType)).toEqual([
        'close.started',
        'close.entriesPosted',
        'close.periodLocked',
      ]);
    });
  });

  // Its own test, deliberately: a rejected INSERT aborts the whole
  // PostgreSQL transaction (25P02), so nothing can be asserted after it
  // inside the same `withRollback`.
  it('rejects a posting into the now-locked period, from a path that knows nothing about the close', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);

      await close.startClose(period.id, marufId);
      await settleReviewSteps(close, period.id, marufId);
      await close.postClosingEntries(period.id, marufId);
      await close.lockPeriod(period.id, marufId);

      await expect(
        insertJournalEntry(tx, {
          entryType: 'EXPENSE',
          entryDate: IN_SEPTEMBER,
          createdByFounderId: marufId,
          reason: 'Late expense that must not be accepted',
        }),
      ).rejects.toThrow(/PL-01 violation/);
    });
  });

  it('reopens the locked period, reversing the closing entries as one linked set and restoring every balance', async () => {
    await withRollback(async (tx) => {
      const { period, marufId } = await seedSeptemberLedger(tx);
      const close = makeCloseService(tx);

      await close.startClose(period.id, marufId);
      await settleReviewSteps(close, period.id, marufId);
      const closed = await close.postClosingEntries(period.id, marufId);
      await close.lockPeriod(period.id, marufId);

      const reopened = await close.reopenPeriod(
        period.id,
        marufId,
        'September invoice arrived after the close',
      );

      expect(reopened.fiscalPeriod.status).toBe('OPEN');
      expect(reopened.fiscalPeriod.lockedAt).toBeNull();
      expect(reopened.closeRun.status).toBe('ABANDONED');
      expect(reopened.reversalEntries).toHaveLength(closed.entries.length);

      // TR-CLO-02: "as a linked set" — one shared provenance key, and every
      // reversal points at the closing entry it undoes.
      const reversedIds = reopened.reversalEntries.map((entry) => entry.reversalOfEntryId).sort();
      expect(reversedIds).toEqual(closed.entries.map((entry) => entry.id).sort());
      for (const entry of reopened.reversalEntries) {
        // Inherited, not supplied: the reversal of a closing entry is a
        // closing entry — and without the flag Trigger 10 would have
        // refused the insert.
        expect(entry.isClosing).toBe(true);
        expect(entry.sourceType).toBe('close-run-reopen');
        expect(entry.sourceId).toBe(closed.closeRun.id);
      }

      // Every September balance is back where it was before the close.
      expect((await septemberMovement(tx, '4100')).toFixed(2)).toBe('300000.00');
      expect((await septemberMovement(tx, '4910')).toFixed(2)).toBe('-25000.00');
      expect((await septemberMovement(tx, '5100')).toFixed(2)).toBe('150000.00');
      expect((await septemberMovement(tx, '3110')).toFixed(2)).toBe('-40000.00');
      expect((await septemberMovement(tx, '3300')).toFixed(2)).toBe('0.00');
      expect((await septemberMovement(tx, '3900')).toFixed(2)).toBe('0.00');

      // And an ordinary posting is accepted again.
      const entry = await insertJournalEntry(tx, {
        entryType: 'EXPENSE',
        entryDate: IN_SEPTEMBER,
        createdByFounderId: marufId,
        reason: 'The late invoice',
      });
      expect(entry.id).toBeTruthy();
    });
  });

  it('closes a LOSS period in the opposite direction: debit Retained Earnings, credit Income Summary', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx, { name: 'S-15 Loss Bank' });
      const period = await createMonthlyPeriod(tx, SEPTEMBER_START, SEPTEMBER_END);

      // Revenue 10,000.00, expense 25,000.00 → net LOSS of 15,000.00.
      await post(tx, {
        entryType: 'CAPITAL_CONTRIBUTION',
        entryDate: IN_SEPTEMBER,
        founderId: maruf.id,
        reason: 'Float',
        moneyAccountId: bank.id,
        moneyLines: [{ code: '1100', debit: '100000.00' }],
        lines: [{ code: '3100', credit: '100000.00', founderId: maruf.id }],
      });
      await post(tx, {
        entryType: 'REVENUE',
        entryDate: IN_SEPTEMBER,
        founderId: maruf.id,
        reason: 'Small job',
        moneyAccountId: bank.id,
        moneyLines: [{ code: '1100', debit: '10000.00' }],
        lines: [{ code: '4100', credit: '10000.00' }],
      });
      await post(tx, {
        entryType: 'EXPENSE',
        entryDate: IN_SEPTEMBER,
        founderId: maruf.id,
        reason: 'Salaries',
        moneyAccountId: bank.id,
        moneyLines: [{ code: '1100', credit: '25000.00' }],
        lines: [{ code: '5100', debit: '25000.00' }],
      });

      const close = makeCloseService(tx);
      await close.startClose(period.id, maruf.id);
      await settleReviewSteps(close, period.id, maruf.id);
      const result = await close.postClosingEntries(period.id, maruf.id);

      expect(result.plan.netIncome.toFixed(2)).toBe('-15000.00');
      // Step 3b — the inverse of the profit case, and no step 4 at all.
      expect(result.entries).toHaveLength(3);
      const step3 = result.entries[2]!;
      const lines = await Promise.all(
        step3.lines.map(async (line) => {
          const account = await tx.account.findUniqueOrThrow({ where: { id: line.accountId } });
          return {
            code: account.code,
            debit: line.debit.toFixed(2),
            credit: line.credit.toFixed(2),
          };
        }),
      );
      expect(lines).toEqual([
        { code: '3900', debit: '0.00', credit: '15000.00' },
        { code: '3300', debit: '15000.00', credit: '0.00' },
      ]);

      // ΔRE = −15,000.00 = net income (−15,000.00) − distributions (0.00).
      expect((await septemberMovement(tx, '3300')).toFixed(2)).toBe('-15000.00');
      expect((await septemberMovement(tx, '3900')).toFixed(2)).toBe('0.00');
      expect(result.verification.passed).toBe(true);
    });
  });
});

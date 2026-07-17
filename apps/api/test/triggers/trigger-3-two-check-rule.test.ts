import { describe, expect, it } from 'vitest';
import type { Prisma } from '@prisma/client';
import {
  createTestMoneyAccount,
  getFounderEquityAccounts,
  getSeededAccount,
  getSeededFounders,
  insertJournalEntry,
  insertJournalLine,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';

/**
 * Trigger 3 — The Two-Check Rule (BR-19, WD-02, BR-25). Immediate trigger
 * on journal_lines; every sub-rule is exercised as its own group: (a) the
 * money location floor (applies to every entry type), (b) the Profit
 * Withdrawal floor, (c) the Capital Return capped-formula, plus the
 * explicit Loss Allocation exemption the trigger's own comment calls out.
 */

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('Trigger 3 — Two-Check Rule', () => {
  describe('(a) money location floor — BR-19', () => {
    it('positive: draining a money account exactly to zero succeeds', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const capital = await getSeededAccount(tx, '3100');
        const expense = await getSeededAccount(tx, '6100');
        const money = await createTestMoneyAccount(tx);

        const fund = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: bank.id,
          debit: '500.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: capital.id,
          credit: '500.00',
        });

        const spend = await insertJournalEntry(tx, {
          entryType: 'EXPENSE',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: spend.id,
          accountId: expense.id,
          debit: '500.00',
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: spend.id,
            accountId: bank.id,
            credit: '500.00',
            moneyAccountId: money.id,
          }),
        ).resolves.toBeDefined();
      });
    });

    it('negative: draining one paisa past zero fails with BR-19', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const capital = await getSeededAccount(tx, '3100');
        const bank = await getSeededAccount(tx, '1100');
        const expense = await getSeededAccount(tx, '6100');
        const money = await createTestMoneyAccount(tx);

        const fund = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: bank.id,
          debit: '500.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: capital.id,
          credit: '500.00',
        });

        const spend = await insertJournalEntry(tx, {
          entryType: 'EXPENSE',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: spend.id,
          accountId: expense.id,
          debit: '500.01',
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: spend.id,
            accountId: bank.id,
            credit: '500.01',
            moneyAccountId: money.id,
          }),
        ).rejects.toThrow(/BR-19/);
      });
    });

    it('boundary: applies uniformly regardless of entry type', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const money = await createTestMoneyAccount(tx);
        const bank = await getSeededAccount(tx, '1100');

        // No prior funding at all — even a TRANSFER out of an empty money
        // account must be rejected; the floor is entry-type-agnostic.
        const entry = await insertJournalEntry(tx, {
          entryType: 'TRANSFER',
          createdByFounderId: maruf.id,
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: entry.id,
            accountId: bank.id,
            credit: '1.00',
            moneyAccountId: money.id,
          }),
        ).rejects.toThrow(/BR-19/);
      });
    });

    it('concurrency: independent money accounts in concurrent transactions enforce their own floor without cross-contamination', async () => {
      // A genuine shared-row race (two transactions fighting over the SAME
      // money account's last taka) would require committing the setup
      // balance first so both concurrent transactions can see it — but
      // Trigger 5 makes committed journal rows permanently undeletable, so
      // deliberately committing throwaway test data into the real ledger to
      // manufacture that race is not an acceptable tradeoff here. Instead,
      // this proves the more fundamental property: concurrent transactions
      // each see and enforce their own floor correctly under SERIALIZABLE
      // isolation, with no leakage between them.
      const attemptOverdraft = () =>
        withRollback(async (tx) => {
          const { maruf } = await getSeededFounders(tx);
          const money = await createTestMoneyAccount(tx);
          const bank = await getSeededAccount(tx, '1100');
          const entry = await insertJournalEntry(tx, {
            entryType: 'TRANSFER',
            createdByFounderId: maruf.id,
          });
          return insertJournalLine(tx, {
            journalEntryId: entry.id,
            accountId: bank.id,
            credit: '1.00',
            moneyAccountId: money.id,
          });
        });

      const outcomes = await Promise.allSettled([attemptOverdraft(), attemptOverdraft()]);
      expect(outcomes.every((o) => o.status === 'rejected')).toBe(true);
      for (const o of outcomes) {
        if (o.status === 'rejected') expect(String(o.reason)).toMatch(/BR-19/);
      }
    });
  });

  describe('(b) Profit Withdrawal floor — WD-02', () => {
    async function fundProfitShare(
      tx: Prisma.TransactionClient,
      founderId: string,
      amount: string,
    ) {
      const pAndL = await getSeededAccount(tx, '3900');
      const { profitShare: account } = await getFounderEquityAccounts(tx, founderId);
      const entry = await insertJournalEntry(tx, {
        entryType: 'PROFIT_ALLOCATION',
        createdByFounderId: founderId,
      });
      await insertJournalLine(tx, { journalEntryId: entry.id, accountId: pAndL.id, debit: amount });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: account.id,
        credit: amount,
      });
      return account;
    }

    it('positive: withdrawing exactly the available Profit Share balance succeeds', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const capital = await getSeededAccount(tx, '3100');
        const money = await createTestMoneyAccount(tx);

        const fund = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: bank.id,
          debit: '2000.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: capital.id,
          credit: '2000.00',
        });

        const profitShareAccount = await fundProfitShare(tx, maruf.id, '300.00');

        const withdrawal = await insertJournalEntry(tx, {
          entryType: 'PROFIT_WITHDRAWAL',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: withdrawal.id,
          accountId: bank.id,
          credit: '300.00',
          moneyAccountId: money.id,
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: withdrawal.id,
            accountId: profitShareAccount.id,
            debit: '300.00',
          }),
        ).resolves.toBeDefined();
      });
    });

    it('negative: withdrawing more than the available Profit Share balance fails with WD-02', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const capital = await getSeededAccount(tx, '3100');
        const money = await createTestMoneyAccount(tx);

        const fund = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: bank.id,
          debit: '2000.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: capital.id,
          credit: '2000.00',
        });

        const profitShareAccount = await fundProfitShare(tx, maruf.id, '300.00');

        const withdrawal = await insertJournalEntry(tx, {
          entryType: 'PROFIT_WITHDRAWAL',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: withdrawal.id,
          accountId: bank.id,
          credit: '300.01',
          moneyAccountId: money.id,
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: withdrawal.id,
            accountId: profitShareAccount.id,
            debit: '300.01',
          }),
        ).rejects.toThrow(/WD-02/);
      });
    });

    it('boundary: with zero Profit Share balance, any withdrawal fails', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const capital = await getSeededAccount(tx, '3100');
        const money = await createTestMoneyAccount(tx);

        const fund = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: bank.id,
          debit: '2000.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: capital.id,
          credit: '2000.00',
        });

        const { profitShare } = await getFounderEquityAccounts(tx, maruf.id);

        const withdrawal = await insertJournalEntry(tx, {
          entryType: 'PROFIT_WITHDRAWAL',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: withdrawal.id,
          accountId: bank.id,
          credit: '0.01',
          moneyAccountId: money.id,
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: withdrawal.id,
            accountId: profitShare.id,
            debit: '0.01',
          }),
        ).rejects.toThrow(/WD-02/);
      });
    });
  });

  describe('(c) Capital Return capped combined-position formula — BR-25', () => {
    it('positive: return exactly at Capital balance (Profit Share neutral) succeeds', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const capital = await getSeededAccount(tx, '3100');
        const money = await createTestMoneyAccount(tx);

        const fund = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: bank.id,
          debit: '1000.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: capital.id,
          credit: '1000.00',
        });

        const ret = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_RETURN',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: ret.id,
          accountId: bank.id,
          credit: '1000.00',
          moneyAccountId: money.id,
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: ret.id,
            accountId: capital.id,
            debit: '1000.00',
          }),
        ).resolves.toBeDefined();
      });
    });

    it('negative: return exceeding Capital balance fails with BR-25', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const capital = await getSeededAccount(tx, '3100');
        const revenue = await getSeededAccount(tx, '4100');
        const money = await createTestMoneyAccount(tx);

        const fund = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: bank.id,
          debit: '1000.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: capital.id,
          credit: '1000.00',
        });

        // Give the money location cash headroom beyond the capital being
        // returned, so BR-19 (cash floor) passes cleanly and the return is
        // rejected on the equity cap (BR-25) alone — isolating the check
        // this test targets. Revenue doesn't touch the equity account.
        const topUp = await insertJournalEntry(tx, {
          entryType: 'REVENUE',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: topUp.id,
          accountId: bank.id,
          debit: '1.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: topUp.id,
          accountId: revenue.id,
          credit: '1.00',
        });

        const ret = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_RETURN',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: ret.id,
          accountId: bank.id,
          credit: '1000.01',
          moneyAccountId: money.id,
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: ret.id,
            accountId: capital.id,
            debit: '1000.01',
          }),
        ).rejects.toThrow(/BR-25/);
      });
    });

    it('boundary: an absorbed loss (negative Profit Share) reduces the available Capital Return cap', async () => {
      await withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const capital = await getSeededAccount(tx, '3100');
        const pAndL = await getSeededAccount(tx, '3900');
        const money = await createTestMoneyAccount(tx);
        const { profitShare } = await getFounderEquityAccounts(tx, maruf.id);

        const fund = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: bank.id,
          debit: '1000.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: capital.id,
          credit: '1000.00',
        });

        // Loss Allocation is exempt from any equity floor (trigger's own
        // documented exemption) — this must succeed even though it drives
        // Profit Share negative.
        const loss = await insertJournalEntry(tx, {
          entryType: 'LOSS_ALLOCATION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: loss.id,
          accountId: profitShare.id,
          debit: '200.00',
        });
        await expect(
          insertJournalLine(tx, { journalEntryId: loss.id, accountId: pAndL.id, credit: '200.00' }),
        ).resolves.toBeDefined();

        // available = GREATEST(0, 1000 + LEAST(0, -200)) = 800
        const retOk = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_RETURN',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: retOk.id,
          accountId: bank.id,
          credit: '800.00',
          moneyAccountId: money.id,
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: retOk.id,
            accountId: capital.id,
            debit: '800.00',
          }),
        ).resolves.toBeDefined();

        const retFail = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_RETURN',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: retFail.id,
          accountId: bank.id,
          credit: '0.01',
          moneyAccountId: money.id,
        });
        await expect(
          insertJournalLine(tx, {
            journalEntryId: retFail.id,
            accountId: capital.id,
            debit: '0.01',
          }),
        ).rejects.toThrow(/BR-25/);
      });
    });
  });
});

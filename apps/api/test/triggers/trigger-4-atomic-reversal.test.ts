import { describe, expect, it } from 'vitest';
import {
  checkDeferredConstraintsNow,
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
 * Trigger 4 — Atomic Reversal (BR-26). Deferred constraint trigger, fires
 * at commit time — evaluated early via checkDeferredConstraintsNow, same
 * as Trigger 1 (see test/helpers/db-test.ts).
 */

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('Trigger 4 — Atomic Reversal (BR-26)', () => {
  it('positive: reversing both the source entry and its linked allocation together succeeds', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await getSeededAccount(tx, '1100');
      const revenue = await getSeededAccount(tx, '4100');
      const pAndL = await getSeededAccount(tx, '3900');
      const { profitShare } = await getFounderEquityAccounts(tx, maruf.id);
      const money = await createTestMoneyAccount(tx);

      const source = await insertJournalEntry(tx, {
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: source.id,
        accountId: bank.id,
        debit: '500.00',
        moneyAccountId: money.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: source.id,
        accountId: revenue.id,
        credit: '500.00',
      });

      const allocation = await insertJournalEntry(tx, {
        entryType: 'FORMAL_EQUITY_ADJUSTMENT',
        createdByFounderId: maruf.id,
        sourceEntryId: source.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: allocation.id,
        accountId: pAndL.id,
        debit: '500.00',
      });
      await insertJournalLine(tx, {
        journalEntryId: allocation.id,
        accountId: profitShare.id,
        credit: '500.00',
      });

      const reversalOfAllocation = await insertJournalEntry(tx, {
        entryType: 'REVERSAL',
        createdByFounderId: maruf.id,
        reversalOfEntryId: allocation.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: reversalOfAllocation.id,
        accountId: pAndL.id,
        credit: '500.00',
      });
      await insertJournalLine(tx, {
        journalEntryId: reversalOfAllocation.id,
        accountId: profitShare.id,
        debit: '500.00',
      });

      const reversalOfSource = await insertJournalEntry(tx, {
        entryType: 'REVERSAL',
        createdByFounderId: maruf.id,
        reversalOfEntryId: source.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: reversalOfSource.id,
        accountId: revenue.id,
        debit: '500.00',
      });
      await insertJournalLine(tx, {
        journalEntryId: reversalOfSource.id,
        accountId: bank.id,
        credit: '500.00',
        moneyAccountId: money.id,
      });

      await expect(checkDeferredConstraintsNow(tx)).resolves.not.toThrow();
    });
  });

  it('negative: reversing only the source entry, leaving its linked allocation unreversed, fails with BR-26', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await getSeededAccount(tx, '1100');
      const revenue = await getSeededAccount(tx, '4100');
      const pAndL = await getSeededAccount(tx, '3900');
      const { profitShare } = await getFounderEquityAccounts(tx, maruf.id);
      const money = await createTestMoneyAccount(tx);

      const source = await insertJournalEntry(tx, {
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: source.id,
        accountId: bank.id,
        debit: '500.00',
        moneyAccountId: money.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: source.id,
        accountId: revenue.id,
        credit: '500.00',
      });

      const allocation = await insertJournalEntry(tx, {
        entryType: 'FORMAL_EQUITY_ADJUSTMENT',
        createdByFounderId: maruf.id,
        sourceEntryId: source.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: allocation.id,
        accountId: pAndL.id,
        debit: '500.00',
      });
      await insertJournalLine(tx, {
        journalEntryId: allocation.id,
        accountId: profitShare.id,
        credit: '500.00',
      });

      const reversalOfSource = await insertJournalEntry(tx, {
        entryType: 'REVERSAL',
        createdByFounderId: maruf.id,
        reversalOfEntryId: source.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: reversalOfSource.id,
        accountId: revenue.id,
        debit: '500.00',
      });
      await insertJournalLine(tx, {
        journalEntryId: reversalOfSource.id,
        accountId: bank.id,
        credit: '500.00',
        moneyAccountId: money.id,
      });

      await expect(checkDeferredConstraintsNow(tx)).rejects.toThrow(/BR-26/);
    });
  });

  it('boundary: reversing an entry with no linked allocation needs no pairing', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await getSeededAccount(tx, '1100');
      const expense = await getSeededAccount(tx, '6100');
      const capital = await getSeededAccount(tx, '3100');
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

      const source = await insertJournalEntry(tx, {
        entryType: 'EXPENSE',
        createdByFounderId: maruf.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: source.id,
        accountId: expense.id,
        debit: '100.00',
      });
      await insertJournalLine(tx, {
        journalEntryId: source.id,
        accountId: bank.id,
        credit: '100.00',
        moneyAccountId: money.id,
      });

      const reversal = await insertJournalEntry(tx, {
        entryType: 'REVERSAL',
        createdByFounderId: maruf.id,
        reversalOfEntryId: source.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: reversal.id,
        accountId: bank.id,
        debit: '100.00',
        moneyAccountId: money.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: reversal.id,
        accountId: expense.id,
        credit: '100.00',
      });

      await expect(checkDeferredConstraintsNow(tx)).resolves.not.toThrow();
    });
  });

  it('concurrency: two independent reversal chains in separate transactions proceed without interfering', async () => {
    const runChain = () =>
      withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const bank = await getSeededAccount(tx, '1100');
        const expense = await getSeededAccount(tx, '6100');
        const capital = await getSeededAccount(tx, '3100');
        const money = await createTestMoneyAccount(tx);

        const fund = await insertJournalEntry(tx, {
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: bank.id,
          debit: '50.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: fund.id,
          accountId: capital.id,
          credit: '50.00',
        });

        const source = await insertJournalEntry(tx, {
          entryType: 'EXPENSE',
          createdByFounderId: maruf.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: source.id,
          accountId: expense.id,
          debit: '20.00',
        });
        await insertJournalLine(tx, {
          journalEntryId: source.id,
          accountId: bank.id,
          credit: '20.00',
          moneyAccountId: money.id,
        });

        const reversal = await insertJournalEntry(tx, {
          entryType: 'REVERSAL',
          createdByFounderId: maruf.id,
          reversalOfEntryId: source.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: reversal.id,
          accountId: bank.id,
          debit: '20.00',
          moneyAccountId: money.id,
        });
        await insertJournalLine(tx, {
          journalEntryId: reversal.id,
          accountId: expense.id,
          credit: '20.00',
        });

        await checkDeferredConstraintsNow(tx);
        return reversal.id;
      });

    const results = await Promise.all([runChain(), runChain()]);
    expect(new Set(results).size).toBe(2);
  });
});

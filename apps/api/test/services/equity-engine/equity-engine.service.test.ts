import { describe, it, expect } from 'vitest';
import {
  isLiveDatabaseAvailable,
  withRollback,
  checkDeferredConstraintsNow,
  getSeededFounders,
  getSeededAccount,
  createTestMoneyAccount,
  insertJournalEntry,
  insertJournalLine,
} from '../../helpers/db-test.js';
import { txRepositories } from '../../helpers/tx-repositories.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { EquityEngineImpl } from '../../../src/services/equity-engine/equity-engine.service.js';
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';
import { CapitalReturnCapExceededError } from '../../../src/errors/LedgerErrors.js';
import { NotFoundError } from '../../../src/errors/AppError.js';

const dbAvailable = await isLiveDatabaseAvailable();

function buildEquity(repos: ReturnType<typeof txRepositories>): EquityEngineImpl {
  return new EquityEngineImpl(
    repos.accounts,
    repos.accountResolver,
    repos.moneyAccounts,
    new JournalPostingServiceImpl(repos.unitOfWork),
  );
}

function buildBalances(repos: ReturnType<typeof txRepositories>): BalanceEngineImpl {
  return new BalanceEngineImpl(
    repos.accounts,
    repos.moneyAccounts,
    repos.founders,
    repos.journalLines,
  );
}

/**
 * Seeds an owner's Profit Share (drawings) balance directly, the way the
 * September close fixture does.
 *
 * This is the only remaining way a Profit Share account acquires a positive
 * balance now that the 50/50 sweep is retired: a deliberate equity movement
 * posted by a human, not an automatic per-founder allocation. Trigger 3's
 * WD-02 floor still refuses a PROFIT_WITHDRAWAL that would take the account
 * below zero, so a withdrawal test has to establish the balance first.
 */
async function seedProfitShare(
  tx: Parameters<typeof insertJournalEntry>[0],
  founderId: string,
  profitShareAccountId: string,
  amount: string,
): Promise<void> {
  const retainedEarnings = await getSeededAccount(tx, '3300');
  const entry = await insertJournalEntry(tx, {
    entryType: 'FORMAL_EQUITY_ADJUSTMENT',
    createdByFounderId: founderId,
    reason: 'Test setup: allocate earnings to an owner',
  });
  await insertJournalLine(tx, {
    journalEntryId: entry.id,
    accountId: retainedEarnings.id,
    debit: amount,
  });
  await insertJournalLine(tx, {
    journalEntryId: entry.id,
    accountId: profitShareAccountId,
    credit: amount,
    founderId,
  });
}

describe.skipIf(!dbAvailable)('EquityEngineImpl (live database)', () => {
  it('contributeCapital raises NotFoundError, not a raw Prisma error, for an unknown founderId', async () => {
    await withRollback(async (tx) => {
      const bank = await createTestMoneyAccount(tx);
      const equity = buildEquity(txRepositories(tx));

      await expect(
        equity.contributeCapital({
          founderId: '018f4d3a-0000-7000-8000-000000000000',
          amount: '100.00',
          moneyAccountId: bank.id,
          createdByFounderId: '018f4d3a-0000-7000-8000-000000000000',
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  it('contributeCapital increases the founder Capital balance and the money location together', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const equity = buildEquity(repos);
      const balances = buildBalances(repos);

      await equity.contributeCapital({
        founderId: maruf.id,
        amount: '100000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      const founderEquity = await balances.getFounderEquity(maruf.id);
      expect(founderEquity.capitalBalance.toFixed(2)).toBe('100000.00');
      expect((await balances.getMoneyAccountBalance(bank.id)).toFixed(2)).toBe('100000.00');
    });
  });

  it('reproduces the Architecture §10.1 worked example: Capital 500,000 with Profit Share -600,000 caps Available Capital Return at 0', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const equity = buildEquity(txRepositories(tx));

      // Maruf's exact worked-example position: Capital 500,000, Profit
      // Share -600,000. The negative Profit Share is set up by low-level
      // insert (test-only setup) because no service method drives an
      // owner's share negative — the 50/50 loss allocation that once did is
      // retired, and Trigger 3 refuses to let a withdrawal do it.
      await equity.contributeCapital({
        founderId: maruf.id,
        amount: '500000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      const retainedEarnings = await getSeededAccount(tx, '3300');
      const marufProfitShare = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'PROFIT_SHARE' },
      });
      const lossEntry = await insertJournalEntry(tx, {
        entryType: 'FORMAL_EQUITY_ADJUSTMENT',
        createdByFounderId: maruf.id,
        reason: 'Test setup: accumulated losses charged to an owner',
      });
      await insertJournalLine(tx, {
        journalEntryId: lossEntry.id,
        accountId: marufProfitShare.id,
        debit: '600000.00',
        founderId: maruf.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: lossEntry.id,
        accountId: retainedEarnings.id,
        credit: '600000.00',
      });
      await checkDeferredConstraintsNow(tx);

      // Available Capital Return = max(0, 500,000 + min(0, -600,000)) = 0
      await expect(
        equity.returnCapital({
          founderId: maruf.id,
          amount: '1.00', // even 1 taka should be rejected — cap is exactly 0
          moneyAccountId: bank.id,
          createdByFounderId: maruf.id,
        }),
      ).rejects.toBeInstanceOf(CapitalReturnCapExceededError);
    });
  });

  it('withdrawProfit reduces the Profit Share balance', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const equity = buildEquity(repos);
      const balances = buildBalances(repos);

      // Fund the bank, then give Maruf a Profit Share balance to draw on.
      await equity.contributeCapital({
        founderId: maruf.id,
        amount: '200000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      const marufProfitShare = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'PROFIT_SHARE' },
      });
      await seedProfitShare(tx, maruf.id, marufProfitShare.id, '400000.00');
      await checkDeferredConstraintsNow(tx);

      await equity.withdrawProfit({
        founderId: maruf.id,
        amount: '100000.00',
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      const founderEquity = await balances.getFounderEquity(maruf.id);
      expect(founderEquity.profitShareBalance.toFixed(2)).toBe('300000.00'); // 400,000 - 100,000
      // Capital is untouched by a profit withdrawal.
      expect(founderEquity.capitalBalance.toFixed(2)).toBe('200000.00');
    });
  });
});

/**
 * Not gated on a live database: the point is the SHAPE of the service, and
 * the shape is what stops profit reaching equity twice. Equity Engine moves
 * money in and out of a named owner's equity on request; it computes nobody's
 * share of a period's profit. That job belongs to Close Service alone
 * (FR-142) — see single-path-to-equity.test.ts for the posting proof.
 */
describe('EquityEngineImpl surface', () => {
  it('exposes no profit-allocation method — profit reaches equity only through the close', () => {
    expect(Object.getOwnPropertyNames(EquityEngineImpl.prototype).sort()).toEqual([
      'constructor',
      'contributeCapital',
      'resolveMoneyAndEquity',
      'returnCapital',
      'withdrawProfit',
    ]);
  });
});

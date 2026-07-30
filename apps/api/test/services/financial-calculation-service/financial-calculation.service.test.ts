import { describe, it, expect, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  isLiveDatabaseAvailable,
  withRollback,
  checkDeferredConstraintsNow,
  getSeededFounders,
  createTestMoneyAccount,
} from '../../helpers/db-test.js';
import { txRepositories } from '../../helpers/tx-repositories.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';
import { FinancialCalculationServiceImpl } from '../../../src/services/financial-calculation-service/financial-calculation.service.js';
import type { AccountRepository } from '../../../src/repositories/account-repository/types.js';
import type { JournalLineRepository } from '../../../src/repositories/journal-line-repository/types.js';
import type { BalanceEngine } from '../../../src/services/balance-engine/types.js';

const dbAvailable = await isLiveDatabaseAvailable();

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

function buildCalc(repos: ReturnType<typeof txRepositories>): FinancialCalculationServiceImpl {
  const balances = new BalanceEngineImpl(
    repos.accounts,
    repos.moneyAccounts,
    repos.founders,
    repos.journalLines,
  );
  return new FinancialCalculationServiceImpl(repos.accounts, repos.journalLines, balances);
}

describe.skipIf(!dbAvailable)('FinancialCalculationServiceImpl (live database)', () => {
  it('getMoneySnapshot reports total liquid + assets = total net worth (BR-18)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const calc = buildCalc(repos);
      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });
      const fixedAssetsAccount = await tx.account.findUniqueOrThrow({ where: { code: '1500' } });

      // Snapshot BEFORE posting this test's own fixtures and assert the
      // DELTA, not an absolute total -- a shared dev database can already
      // carry real, permanently-immutable history (Trigger 5) from prior
      // live verification runs, so "the whole business's total liquid
      // cash is exactly X" can never be a safe assumption here. The
      // arithmetic relationship (BR-18) is what this test actually
      // verifies, and a delta proves it identically without requiring a
      // pristine database.
      const before = await calc.getMoneySnapshot();

      await posting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '100000.00', moneyAccountId: bank.id },
          { accountId: capitalAccount.id, credit: '100000.00', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);
      await posting.post({
        entryType: 'ASSET_CONVERSION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: fixedAssetsAccount.id, debit: '30000.00' },
          { accountId: bankGL.id, credit: '30000.00', moneyAccountId: bank.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const after = await calc.getMoneySnapshot();
      expect(after.totalLiquid.minus(before.totalLiquid).toFixed(2)).toBe('70000.00');
      expect(after.totalAssets.minus(before.totalAssets).toFixed(2)).toBe('30000.00');
      expect(after.totalNetWorth.minus(before.totalNetWorth).toFixed(2)).toBe('100000.00');
    });
  });
});

describe('FinancialCalculationServiceImpl.getRunway (CF-02)', () => {
  // getRunway deliberately aggregates expense history and liquid balance
  // GLOBALLY, business-wide, by design (Architecture CF-02) -- there is no
  // money-account or date-range scope that could isolate it from ambient
  // dev-database history the way the reconciliation tests scope by Money
  // Account. Fresh fixtures can only ever ADD to a shared dev database's
  // trailing-3-month expense total, never guarantee it's zero, so the
  // "null when there's no expense history" branch is exercised here
  // against fake repositories instead of the live database -- the same
  // isolation goal as the delta fix above (never assume the shared dev
  // database has no history), applied the way that fits a pure
  // division-by-zero guard rather than a real-Postgres arithmetic check.
  function buildFakeCalc(totalExpenseDebit: Prisma.Decimal, liquidBalance: Prisma.Decimal) {
    const accounts: AccountRepository = {
      findMany: vi.fn(),
      findByCode: vi.fn(),
      findById: vi.fn(),
      findFirstByFounderAndSubtype: vi.fn(),
      getByCodeOrThrow: vi.fn(),
      getByIdOrThrow: vi.fn(),
      getFirstByFounderAndSubtypeOrThrow: vi.fn(),
    };
    const journalLines: JournalLineRepository = {
      create: vi.fn(),
      aggregateDebitCredit: vi.fn().mockResolvedValue({ debit: totalExpenseDebit, credit: d('0') }),
      findManyWithEntryDate: vi.fn(),
    };
    const balances: BalanceEngine = {
      getMoneyAccountBalance: vi.fn(),
      getMoneyAccountBalanceAsOf: vi.fn(),
      getAllMoneyAccountBalances: vi.fn(),
      getTotalLiquidBalance: vi.fn().mockResolvedValue(liquidBalance),
      getAccountBalance: vi.fn(),
      getAccountMovementForPeriod: vi.fn(),
      getFounderEquity: vi.fn(),
      getAllFounderEquity: vi.fn(),
      getTrialBalanceTotals: vi.fn(),
    };
    return new FinancialCalculationServiceImpl(accounts, journalLines, balances);
  }

  it('returns null when there is no expense history (CF-02)', async () => {
    const calc = buildFakeCalc(d('0'), d('50000'));
    const runway = await calc.getRunway();
    expect(runway.runwayMonths).toBeNull();
  });

  it('returns a computed runway when there is expense history', async () => {
    const calc = buildFakeCalc(d('9000'), d('60000'));
    const runway = await calc.getRunway(3);
    expect(runway.avgMonthlyExpense.toFixed(2)).toBe('3000.00');
    expect(runway.runwayMonths?.toFixed(2)).toBe('20.00');
  });
});

import { Prisma } from '@prisma/client';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { journalLineRepository } from '../../repositories/journal-line-repository/journal-line.repository.js';
import type { JournalLineRepository } from '../../repositories/journal-line-repository/types.js';
import { balanceEngine } from '../balance-engine/balance-engine.service.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import type { FinancialCalculationService, MoneySnapshot, RunwayFigure } from './types.js';

const FIXED_ASSETS_ACCOUNT_CODE = '1500';

export class FinancialCalculationServiceImpl implements FinancialCalculationService {
  constructor(
    private readonly accounts: AccountRepository = accountRepository,
    private readonly journalLines: JournalLineRepository = journalLineRepository,
    private readonly balances: BalanceEngine = balanceEngine,
  ) {}

  async getMoneySnapshot(): Promise<MoneySnapshot> {
    const moneyLocations = await this.balances.getAllMoneyAccountBalances();
    const totalLiquid = moneyLocations.reduce(
      (sum, l) => sum.plus(l.balance),
      new Prisma.Decimal(0),
    );

    const fixedAssetsAccount = await this.accounts.getByCodeOrThrow(FIXED_ASSETS_ACCOUNT_CODE);
    // getAccountBalance returns the account's own normal-balance direction
    // (positive for a debit-normal ASSET account in its expected position).
    const totalAssetsAtCost = await this.balances.getAccountBalance(fixedAssetsAccount.id);

    return {
      moneyLocations,
      totalLiquid,
      totalAssets: totalAssetsAtCost,
      totalNetWorth: totalLiquid.plus(totalAssetsAtCost),
    };
  }

  async getRunway(trailingMonths = 3): Promise<RunwayFigure> {
    const liquidBalance = await this.balances.getTotalLiquidBalance();

    const since = new Date();
    since.setUTCMonth(since.getUTCMonth() - trailingMonths);

    const { debit: totalExpense } = await this.journalLines.aggregateDebitCredit({
      journalEntry: { entryType: 'EXPENSE', entryDate: { gte: since } },
    });
    const avgMonthlyExpense = totalExpense.dividedBy(trailingMonths);

    return {
      liquidBalance,
      avgMonthlyExpense,
      runwayMonths: avgMonthlyExpense.isZero() ? null : liquidBalance.dividedBy(avgMonthlyExpense),
    };
  }
}

export const financialCalculationService = new FinancialCalculationServiceImpl();

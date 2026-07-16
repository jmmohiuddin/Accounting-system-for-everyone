import { Prisma, type PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { balanceEngine } from '../balance-engine/balance-engine.service.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import type { FinancialCalculationService, MoneySnapshot, RunwayFigure } from './types.js';

const FIXED_ASSETS_ACCOUNT_CODE = '1500';

export class FinancialCalculationServiceImpl implements FinancialCalculationService {
  constructor(
    private readonly db: PrismaClient = defaultPrisma,
    private readonly balances: BalanceEngine = balanceEngine,
  ) {}

  async getMoneySnapshot(): Promise<MoneySnapshot> {
    const moneyLocations = await this.balances.getAllMoneyAccountBalances();
    const totalLiquid = moneyLocations.reduce(
      (sum, l) => sum.plus(l.balance),
      new Prisma.Decimal(0),
    );

    const fixedAssetsAccount = await this.db.account.findUniqueOrThrow({
      where: { code: FIXED_ASSETS_ACCOUNT_CODE },
    });
    const totalAssets = await this.balances.getAccountBalance(fixedAssetsAccount.id);
    // Fixed Assets is an ASSET account (debit-normal); getAccountBalance
    // returns the equity-side (credit-normal) convention, so invert here.
    const totalAssetsAtCost = totalAssets.negated();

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

    const result = await this.db.journalLine.aggregate({
      where: { journalEntry: { entryType: 'EXPENSE', entryDate: { gte: since } } },
      _sum: { debit: true },
    });
    const totalExpense = result._sum.debit ?? new Prisma.Decimal(0);
    const avgMonthlyExpense = totalExpense.dividedBy(trailingMonths);

    return {
      liquidBalance,
      avgMonthlyExpense,
      runwayMonths: avgMonthlyExpense.isZero() ? null : liquidBalance.dividedBy(avgMonthlyExpense),
    };
  }
}

export const financialCalculationService = new FinancialCalculationServiceImpl();

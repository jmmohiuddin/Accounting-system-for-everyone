import { Prisma, type PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { NotFoundError } from '../../errors/AppError.js';
import type {
  BalanceEngine,
  FounderEquityBalance,
  MoneyAccountBalance,
  TrialBalanceTotals,
} from './types.js';

type QueryClient = PrismaClient | Prisma.TransactionClient;

/**
 * Single production source for every balance (Architecture §31: no stored
 * balance column anywhere — every balance is always SUM(debit)-SUM(credit),
 * or the equity-side inverse, computed live from journal_lines). Every
 * other service, every API route, and every future UI screen reads
 * balances ONLY through this class — never re-derives one independently
 * (Development Specification: "never calculate balances in controllers,
 * never calculate balances in React, never calculate balances in API
 * routes").
 *
 * Deliberately NOT shared with apps/api/src/verification/balance-utils.ts:
 * that module exists specifically to be an INDEPENDENT second computation
 * (Prisma aggregate + raw SQL, cross-checked against each other) so a bug
 * in production balance logic wouldn't also silently pass the verification
 * framework's own audit. Sharing code between "the number the app shows"
 * and "the number that proves the app is right" would defeat the entire
 * point of that independence (DECISIONS.md: "Verification framework
 * re-derives invariants independently, never trusts the triggers").
 */
export class BalanceEngineImpl implements BalanceEngine {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async getMoneyAccountBalance(moneyAccountId: string): Promise<Prisma.Decimal> {
    const { debit, credit } = await this.sumDebitCredit({ moneyAccountId });
    // Asset normal balance: debit increases, credit decreases.
    return debit.minus(credit);
  }

  async getAllMoneyAccountBalances(): Promise<MoneyAccountBalance[]> {
    const moneyAccounts = await this.db.moneyAccount.findMany({ where: { archivedAt: null } });
    const balances: MoneyAccountBalance[] = [];
    for (const account of moneyAccounts) {
      const balance = await this.getMoneyAccountBalance(account.id);
      balances.push({
        moneyAccountId: account.id,
        name: account.name,
        type: account.type,
        balance,
      });
    }
    return balances;
  }

  async getTotalLiquidBalance(): Promise<Prisma.Decimal> {
    const balances = await this.getAllMoneyAccountBalances();
    return balances.reduce((sum, b) => sum.plus(b.balance), new Prisma.Decimal(0));
  }

  async getAccountBalance(accountId: string): Promise<Prisma.Decimal> {
    const { debit, credit } = await this.sumDebitCredit({ accountId });
    // Equity/liability/revenue normal balance: credit increases, debit decreases.
    return credit.minus(debit);
  }

  async getFounderEquity(founderId: string): Promise<FounderEquityBalance> {
    const founder = await this.db.founder.findUnique({ where: { id: founderId } });
    if (!founder) {
      throw new NotFoundError(`Founder ${founderId} does not exist`);
    }

    const capitalAccount = await this.db.account.findFirst({
      where: { founderId, equitySubtype: 'CAPITAL' },
    });
    const profitShareAccount = await this.db.account.findFirst({
      where: { founderId, equitySubtype: 'PROFIT_SHARE' },
    });
    if (!capitalAccount || !profitShareAccount) {
      throw new NotFoundError(
        `Founder ${founder.name} is missing a Capital or Profit Share account in the Chart ` +
          'of Accounts — the seed did not complete correctly for this founder',
      );
    }

    const capitalBalance = await this.getAccountBalance(capitalAccount.id);
    const profitShareBalance = await this.getAccountBalance(profitShareAccount.id);

    return {
      founderId,
      founderName: founder.name,
      capitalBalance,
      profitShareBalance,
      totalEquity: capitalBalance.plus(profitShareBalance),
    };
  }

  async getAllFounderEquity(): Promise<FounderEquityBalance[]> {
    const founders = await this.db.founder.findMany({ orderBy: { name: 'asc' } });
    const results: FounderEquityBalance[] = [];
    for (const founder of founders) {
      results.push(await this.getFounderEquity(founder.id));
    }
    return results;
  }

  async getTrialBalanceTotals(): Promise<TrialBalanceTotals> {
    const { debit: totalDebit, credit: totalCredit } = await this.sumDebitCredit({});
    return { totalDebit, totalCredit, balanced: totalDebit.equals(totalCredit) };
  }

  /** Shared aggregate-and-default-to-zero pattern — every balance figure in
   * this class starts here; the three callers above differ only in which
   * `journal_lines` filter they apply and how they combine the two sides
   * (asset vs. equity/liability/revenue normal balance). */
  private async sumDebitCredit(
    where: Prisma.JournalLineWhereInput,
  ): Promise<{ debit: Prisma.Decimal; credit: Prisma.Decimal }> {
    const result = await this.db.journalLine.aggregate({
      where,
      _sum: { debit: true, credit: true },
    });
    return {
      debit: result._sum.debit ?? new Prisma.Decimal(0),
      credit: result._sum.credit ?? new Prisma.Decimal(0),
    };
  }
}

export const balanceEngine = new BalanceEngineImpl();

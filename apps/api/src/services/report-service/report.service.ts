import { Prisma, type PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { balanceEngine } from '../balance-engine/balance-engine.service.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import type {
  FounderEquityStatement,
  FounderEquityStatementLine,
  ReportService,
  TrialBalanceLine,
  TrialBalanceReport,
} from './types.js';

export class ReportServiceImpl implements ReportService {
  constructor(
    private readonly db: PrismaClient = defaultPrisma,
    private readonly balances: BalanceEngine = balanceEngine,
  ) {}

  async getTrialBalance(): Promise<TrialBalanceReport> {
    const accounts = await this.db.account.findMany({
      where: { archivedAt: null },
      orderBy: { code: 'asc' },
    });

    const lines: TrialBalanceLine[] = [];
    let totalDebit = new Prisma.Decimal(0);
    let totalCredit = new Prisma.Decimal(0);

    for (const account of accounts) {
      // credit-normal convention (credit - debit) -- positive means a
      // credit balance, negative means a debit balance, regardless of the
      // account's "expected" type. This is sign-based, not type-based, so
      // it's correct even for an account sitting in an unexpected position.
      const balance = await this.balances.getAccountBalance(account.id);
      if (balance.isZero()) {
        continue;
      }

      if (balance.isPositive()) {
        lines.push({
          accountCode: account.code,
          accountName: account.name,
          type: account.type,
          debitBalance: new Prisma.Decimal(0),
          creditBalance: balance,
        });
        totalCredit = totalCredit.plus(balance);
      } else {
        const debitAmount = balance.abs();
        lines.push({
          accountCode: account.code,
          accountName: account.name,
          type: account.type,
          debitBalance: debitAmount,
          creditBalance: new Prisma.Decimal(0),
        });
        totalDebit = totalDebit.plus(debitAmount);
      }
    }

    return {
      asOf: new Date(),
      lines,
      totalDebit,
      totalCredit,
      balanced: totalDebit.equals(totalCredit),
    };
  }

  async getFounderEquityStatement(founderId: string): Promise<FounderEquityStatement> {
    const founder = await this.db.founder.findUniqueOrThrow({ where: { id: founderId } });
    const capitalAccount = await this.db.account.findFirstOrThrow({
      where: { founderId, equitySubtype: 'CAPITAL' },
    });
    const profitShareAccount = await this.db.account.findFirstOrThrow({
      where: { founderId, equitySubtype: 'PROFIT_SHARE' },
    });

    const capitalEntries = await this.buildStatementLines(capitalAccount.id);
    const profitShareEntries = await this.buildStatementLines(profitShareAccount.id);

    return {
      founderId,
      founderName: founder.name,
      capitalEntries,
      profitShareEntries,
      closingCapital: capitalEntries.at(-1)?.runningBalance ?? new Prisma.Decimal(0),
      closingProfitShare: profitShareEntries.at(-1)?.runningBalance ?? new Prisma.Decimal(0),
    };
  }

  private async buildStatementLines(accountId: string): Promise<FounderEquityStatementLine[]> {
    const lines = await this.db.journalLine.findMany({
      where: { accountId },
      include: { journalEntry: true },
      orderBy: [
        { journalEntry: { entryDate: 'asc' } },
        { journalEntry: { serverCreatedAt: 'asc' } },
      ],
    });

    let running = new Prisma.Decimal(0);
    return lines.map((line) => {
      const amount = line.credit.minus(line.debit);
      running = running.plus(amount);
      return {
        date: line.journalEntry.entryDate,
        referenceNumber: line.journalEntry.referenceNumber,
        entryType: line.journalEntry.entryType,
        amount,
        runningBalance: running,
      };
    });
  }
}

export const reportService = new ReportServiceImpl();

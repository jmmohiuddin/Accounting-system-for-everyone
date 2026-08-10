import { Prisma } from '@prisma/client';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { founderRepository } from '../../repositories/founder-repository/founder.repository.js';
import type { FounderRepository } from '../../repositories/founder-repository/types.js';
import { reportRepository } from '../../repositories/report-repository/report.repository.js';
import type { ReportRepository } from '../../repositories/report-repository/types.js';
import { balanceEngine } from '../balance-engine/balance-engine.service.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import type {
  FounderEquityStatement,
  FounderEquityStatementLine,
  ProfitAndLossLine,
  ProfitAndLossReport,
  ReportService,
  TrialBalanceLine,
  TrialBalanceReport,
  VatSummaryReport,
} from './types.js';

/** The Profit/Loss Allocation sweep's own clearing leg (Architecture §7.3)
 * — never a real Revenue/Expense/Other figure. Founder decision
 * (2026-07-27): the P&L Report must never include this account, under
 * any section, regardless of its balance. */
const PL_CLEARING_ACCOUNT_CODE = '3900';

/** Same fixed, seed-guaranteed account Client Due posts a Receipt's VAT
 * portion to (`client-due.service.ts`'s own local constant of the same
 * value) — duplicated here rather than imported, matching this
 * codebase's existing pattern of small per-module account-code constants
 * (e.g. `PL_CLEARING_ACCOUNT_CODE` above, Office Expense's own `6900`). */
const VAT_PAYABLE_ACCOUNT_CODE = '2300';

export class ReportServiceImpl implements ReportService {
  constructor(
    private readonly accounts: AccountRepository = accountRepository,
    private readonly founders: FounderRepository = founderRepository,
    private readonly reports: ReportRepository = reportRepository,
    private readonly balances: BalanceEngine = balanceEngine,
    private readonly events: EventPublisher = eventBus,
  ) {}

  async getTrialBalance(): Promise<TrialBalanceReport> {
    const accounts = await this.accounts.findMany();

    // Performance review (2026-07-16): was a sequential await-per-account
    // loop (N+1). Fetch every balance concurrently first — Promise.all
    // preserves input order in its results array regardless of resolution
    // order, so `balances[i]` still lines up with `accounts[i]` — then do
    // the classification pass (synchronous, no I/O) separately below,
    // keeping the trial balance's line order stable (by account code, per
    // the `accounts` query's own ordering).
    const balances = await Promise.all(
      accounts.map((account) => this.balances.getAccountBalance(account.id)),
    );

    const lines: TrialBalanceLine[] = [];
    let totalDebit = new Prisma.Decimal(0);
    let totalCredit = new Prisma.Decimal(0);

    for (const [index, account] of accounts.entries()) {
      // getAccountBalance returns each account's balance in its OWN
      // normal-balance direction (positive when in its expected position,
      // regardless of type). A debit-normal account (ASSET, EXPENSE) sits
      // in the Debit column while positive; a credit-normal account
      // (LIABILITY, EQUITY, REVENUE, OTHER) sits in the Credit column while
      // positive. Either sitting in the opposite column while negative is
      // an abnormal-but-valid position (e.g. an overdrawn contra-account),
      // still handled correctly here.
      const balance = balances[index]!;
      if (balance.isZero()) {
        continue;
      }

      const debitNormal = account.type === 'ASSET' || account.type === 'EXPENSE';
      const isDebitSide = debitNormal ? balance.isPositive() : balance.isNegative();

      if (isDebitSide) {
        const debitAmount = balance.abs();
        lines.push({
          accountCode: account.code,
          accountName: account.name,
          type: account.type,
          debitBalance: debitAmount,
          creditBalance: new Prisma.Decimal(0),
        });
        totalDebit = totalDebit.plus(debitAmount);
      } else {
        const creditAmount = balance.abs();
        lines.push({
          accountCode: account.code,
          accountName: account.name,
          type: account.type,
          debitBalance: new Prisma.Decimal(0),
          creditBalance: creditAmount,
        });
        totalCredit = totalCredit.plus(creditAmount);
      }
    }

    this.events.publish(createEvent('report.generated', { reportType: 'trial-balance' }));
    return {
      asOf: new Date(),
      lines,
      totalDebit,
      totalCredit,
      balanced: totalDebit.equals(totalCredit),
    };
  }

  async getProfitAndLoss(startDate: Date, endDate: Date): Promise<ProfitAndLossReport> {
    if (startDate > endDate) {
      throw new ValidationError('startDate must not be after endDate');
    }

    const accounts = await this.accounts.findMany();
    const relevant = accounts.filter(
      (account) =>
        (account.type === 'REVENUE' || account.type === 'EXPENSE' || account.type === 'OTHER') &&
        account.code !== PL_CLEARING_ACCOUNT_CODE,
    );
    const movements = await Promise.all(
      relevant.map((account) =>
        this.balances.getAccountMovementForPeriod(account.id, startDate, endDate),
      ),
    );

    const revenueLines: ProfitAndLossLine[] = [];
    const expenseLines: ProfitAndLossLine[] = [];
    const otherIncomeLines: ProfitAndLossLine[] = [];
    const otherExpenseLines: ProfitAndLossLine[] = [];
    let totalRevenue = new Prisma.Decimal(0);
    let totalExpense = new Prisma.Decimal(0);
    let totalOtherIncome = new Prisma.Decimal(0);
    let totalOtherExpense = new Prisma.Decimal(0);

    for (const [index, account] of relevant.entries()) {
      const movement = movements[index]!;
      if (movement.isZero()) continue;
      const line = { accountCode: account.code, accountName: account.name };

      if (account.type === 'REVENUE') {
        revenueLines.push({ ...line, amount: movement });
        totalRevenue = totalRevenue.plus(movement);
      } else if (account.type === 'EXPENSE') {
        expenseLines.push({ ...line, amount: movement });
        totalExpense = totalExpense.plus(movement);
      } else if (movement.isPositive()) {
        // OTHER, in its own normal (credit) position for this period —
        // an ordinary gain/non-operating income.
        otherIncomeLines.push({ ...line, amount: movement });
        totalOtherIncome = totalOtherIncome.plus(movement);
      } else {
        // OTHER, in an abnormal (debit) position for this period —
        // treated as an other-expense-shaped line, magnitude only.
        const magnitude = movement.abs();
        otherExpenseLines.push({ ...line, amount: magnitude });
        totalOtherExpense = totalOtherExpense.plus(magnitude);
      }
    }

    const operatingProfit = totalRevenue.minus(totalExpense);
    const netProfit = operatingProfit.plus(totalOtherIncome).minus(totalOtherExpense);

    this.events.publish(createEvent('report.generated', { reportType: 'profit-and-loss' }));
    return {
      startDate,
      endDate,
      revenueLines,
      totalRevenue,
      expenseLines,
      totalExpense,
      operatingProfit,
      otherIncomeLines,
      totalOtherIncome,
      otherExpenseLines,
      totalOtherExpense,
      netProfit,
    };
  }

  async getFounderEquityStatement(founderId: string): Promise<FounderEquityStatement> {
    // founderId is caller-supplied — an unknown one is an ordinary failure
    // mode, resolved as a typed NotFoundError (found during the Service
    // Layer hardening pass, same class of gap as resolveMoneyLocation and
    // Equity Engine's resolveMoneyAndEquity). Once founder is confirmed to
    // exist, its Capital/Profit Share accounts failing to resolve WOULD
    // mean a broken seed for a real founder — that stays throwing loudly.
    const founder = await this.founders.findById(founderId);
    if (!founder) {
      throw new NotFoundError(`Founder ${founderId} does not exist`);
    }
    const capitalAccount = await this.accounts.getFirstByFounderAndSubtypeOrThrow(
      founderId,
      'CAPITAL',
    );
    const profitShareAccount = await this.accounts.getFirstByFounderAndSubtypeOrThrow(
      founderId,
      'PROFIT_SHARE',
    );

    const capitalEntries = await this.buildStatementLines(capitalAccount.id);
    const profitShareEntries = await this.buildStatementLines(profitShareAccount.id);

    this.events.publish(
      createEvent('report.generated', { reportType: 'founder-equity-statement' }),
    );
    return {
      founderId,
      founderName: founder.name,
      capitalEntries,
      profitShareEntries,
      closingCapital: capitalEntries.at(-1)?.runningBalance ?? new Prisma.Decimal(0),
      closingProfitShare: profitShareEntries.at(-1)?.runningBalance ?? new Prisma.Decimal(0),
    };
  }

  async getVatSummary(startDate: Date, endDate: Date): Promise<VatSummaryReport> {
    if (startDate > endDate) {
      throw new ValidationError('startDate must not be after endDate');
    }

    const vatPayableAccount = await this.accounts.getByCodeOrThrow(VAT_PAYABLE_ACCOUNT_CODE);
    const [vatCollected, vatPayableBalance] = await Promise.all([
      this.balances.getAccountMovementForPeriod(vatPayableAccount.id, startDate, endDate),
      this.balances.getAccountBalance(vatPayableAccount.id),
    ]);

    this.events.publish(createEvent('report.generated', { reportType: 'vat-summary' }));
    return { startDate, endDate, vatCollected, vatPayableBalance };
  }

  private async buildStatementLines(accountId: string): Promise<FounderEquityStatementLine[]> {
    const lines = await this.reports.findStatementLinesForAccount(accountId);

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

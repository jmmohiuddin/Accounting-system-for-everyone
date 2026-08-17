import { Prisma, type AccountRole } from '@prisma/client';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import { accountResolver } from '../account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../account-resolver/types.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { founderRepository } from '../../repositories/founder-repository/founder.repository.js';
import type { FounderRepository } from '../../repositories/founder-repository/types.js';
import { reportRepository } from '../../repositories/report-repository/report.repository.js';
import type { ReportRepository } from '../../repositories/report-repository/types.js';
import { journalLineRepository } from '../../repositories/journal-line-repository/journal-line.repository.js';
import type { JournalLineRepository } from '../../repositories/journal-line-repository/types.js';
import { balanceEngine } from '../balance-engine/balance-engine.service.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import { buildBalanceSheet } from './balance-sheet.js';
import { buildCashFlowStatement } from './cash-flow.js';
import type { CashFlowStatementReport } from './cash-flow/types.js';
import { buildBasisComparison } from './basis/basis-comparison.js';
import { cashBasisRepository as defaultCashBasisRepository } from './basis/cash-basis-reader.js';
import type { CashBasisRepository } from './basis/types.js';
import { buildFinancialStatements } from './financial-statements.js';
import { buildIncomeStatement } from './income-statement.js';
import { buildStatementOfRetainedEarnings } from './retained-earnings.js';
import type { StatementDataDeps } from './statement-data.js';
import { refuseCashBasis } from './statement-support.js';
import { loanRegisterSplitProvider } from './loan-split-provider.js';
import { buildTrialBalance } from './trial-balance.js';
import type {
  BalanceSheetInput,
  BalanceSheetReport,
  BasisComparisonReport,
  FinancialStatementsInput,
  FinancialStatementsReport,
  FounderEquityStatement,
  FounderEquityStatementLine,
  IncomeStatementReport,
  LoanSplitProvider,
  PeriodStatementInput,
  ProfitAndLossLine,
  ProfitAndLossReport,
  ReportService,
  StatementOfRetainedEarningsReport,
  TrialBalanceOptions,
  TrialBalanceReport,
  VatSummaryReport,
} from './types.js';

/** The Profit/Loss Allocation sweep's own clearing leg (Architecture §7.3)
 * — never a real Revenue/Expense/Other figure. Founder decision
 * (2026-07-27): the P&L Report must never include this account, under any
 * section, regardless of its balance.
 *
 * This was the account CODE `'3900'` until rule R-11 / TR-COA-01 removed
 * every code literal from the services. Note it is expressed as a ROLE
 * COMPARISON on rows already fetched, not as a `resolve()` call: the P&L
 * needs to OMIT this account, and resolving it would mean the whole report
 * failing whenever the role happened to be unbound — failing to produce a
 * Profit & Loss because of an account it is trying to leave out. Comparing
 * the property that is already on the row cannot fail, and an unbound role
 * simply means there is nothing to exclude, which is exactly right. */
const PL_CLEARING_ROLE: AccountRole = 'INCOME_SUMMARY';

export class ReportServiceImpl implements ReportService {
  constructor(
    private readonly accounts: AccountRepository = accountRepository,
    private readonly resolver: AccountResolver = accountResolver,
    private readonly founders: FounderRepository = founderRepository,
    private readonly reports: ReportRepository = reportRepository,
    private readonly balances: BalanceEngine = balanceEngine,
    private readonly events: EventPublisher = eventBus,
    private readonly journalLines: JournalLineRepository = journalLineRepository,
    /**
     * FR-151's loan current-vs-long-term split, injected as the narrowest
     * interface the Balance Sheet can be built against (`LoanSplitProvider`).
     *
     * Now wired to the real Loan Register (`LoanRegisterSplitProvider`),
     * which sums each open loan's schedule at the reporting date. The
     * register supplies only the SPLIT; the loan TOTAL still comes from the
     * ledger, so a register bug can misclassify but can never invent money.
     *
     * `unavailableLoanSplitProvider` (in statement-support.ts) remains the
     * fallback contract and is
     * still what a test injects to exercise the unavailable path. It answers
     * "I cannot tell you" every time, and the Balance Sheet then presents
     * the whole loan balance as long-term AND says so on the statement. It
     * is deliberately not a provider returning a zero current portion, which
     * would be indistinguishable from a loan with nothing due within twelve
     * months — presenting an unsplit loan as if it had been split is the
     * exact misstatement FR-151 exists to prevent.
     */
    private readonly loanSplit: LoanSplitProvider = loanRegisterSplitProvider,
    /**
     * FR-155/FR-156's cash-basis lens, injected as its own narrow interface
     * for the same reason `LoanSplitProvider` is: the Income Statement
     * depends on the one question it asks — "what settled in this period,
     * and against which accounts" — not on a repository that could answer
     * many.
     *
     * A test scoping this service to a transaction must scope this too, or
     * the cash column would read committed data while the accrual column
     * read the transaction's.
     */
    private readonly cashBasis: CashBasisRepository = defaultCashBasisRepository,
  ) {}

  /** The dependency bundle the statement builders read through. Assembled
   * from the same injected repositories every other method here uses, so a
   * test that scopes this service to a transaction scopes the statements
   * with it. */
  private get statementDeps(): StatementDataDeps {
    return {
      accounts: this.accounts,
      founders: this.founders,
      balances: this.balances,
      journalLines: this.journalLines,
    };
  }

  async getTrialBalance(options?: TrialBalanceOptions): Promise<TrialBalanceReport> {
    const report = await buildTrialBalance(this.statementDeps, options, new Date());
    this.events.publish(createEvent('report.generated', { reportType: 'trial-balance' }));
    return report;
  }

  async getBalanceSheet(input: BalanceSheetInput): Promise<BalanceSheetReport> {
    const report = await buildBalanceSheet(this.statementDeps, this.loanSplit, input, new Date());
    this.events.publish(createEvent('report.generated', { reportType: 'balance-sheet' }));
    return report;
  }

  async getIncomeStatement(input: PeriodStatementInput): Promise<IncomeStatementReport> {
    const report = await buildIncomeStatement(
      this.statementDeps,
      input,
      new Date(),
      this.cashBasis,
    );
    this.events.publish(createEvent('report.generated', { reportType: 'income-statement' }));
    return report;
  }

  /**
   * FR-154 — the Cash Flow Statement, both presentations at once.
   *
   * Published as its own report type in the audit trail: a founder who ran
   * a Cash Flow Statement went looking for the gap between profit and the
   * bank balance, and recording it as any other statement would lose that.
   */
  async getCashFlowStatement(input: PeriodStatementInput): Promise<CashFlowStatementReport> {
    const report = await buildCashFlowStatement(this.statementDeps, input, new Date());
    this.events.publish(createEvent('report.generated', { reportType: 'cash-flow-statement' }));
    return report;
  }

  /**
   * FR-156 — the same period on both bases, with the differences itemized.
   *
   * Published as `basis-comparison` rather than as `income-statement`: it is
   * a distinct report a founder chose to run, and an audit trail that
   * recorded it as an ordinary Income Statement would lose the fact that
   * somebody went looking for the difference.
   */
  async getBasisComparison(input: PeriodStatementInput): Promise<BasisComparisonReport> {
    const report = await buildBasisComparison(
      this.statementDeps,
      this.cashBasis,
      input,
      new Date(),
    );
    this.events.publish(createEvent('report.generated', { reportType: 'basis-comparison' }));
    return report;
  }

  async getStatementOfRetainedEarnings(
    input: PeriodStatementInput,
  ): Promise<StatementOfRetainedEarningsReport> {
    // Refused HERE and not only in the builder, because the builder runs
    // second: this method produces an Income Statement first (the bridge
    // consumes its net income), and a CASH request would otherwise surface
    // as the Income Statement's own error about a missing reader — a true
    // sentence about the wrong report. The builder keeps its guard as
    // defence in depth for any other caller.
    if (input.basis === 'CASH') refuseCashBasis('Statement of Retained Earnings');

    const generatedAt = new Date();
    // Net income comes from the Income Statement object itself, never from
    // a second derivation — see retained-earnings.ts on why the bridge
    // would otherwise be able to break silently.
    const incomeStatement = await buildIncomeStatement(this.statementDeps, input, generatedAt);
    const report = await buildStatementOfRetainedEarnings(
      this.statementDeps,
      input,
      incomeStatement,
      generatedAt,
    );
    this.events.publish(
      createEvent('report.generated', { reportType: 'statement-of-retained-earnings' }),
    );
    return report;
  }

  async getFinancialStatements(
    input: FinancialStatementsInput,
  ): Promise<FinancialStatementsReport> {
    const report = await buildFinancialStatements(
      this.statementDeps,
      this.loanSplit,
      input,
      new Date(),
    );
    this.events.publish(createEvent('report.generated', { reportType: 'financial-statements' }));
    return report;
  }

  async getProfitAndLoss(startDate: Date, endDate: Date): Promise<ProfitAndLossReport> {
    if (startDate > endDate) {
      throw new ValidationError('The start date comes after the end date. Swap the two.');
    }

    // The two temporary types, which is exactly the set the period close
    // sweeps into equity and exactly the set `isReported` reports on the
    // Income Statement. All three must name ONE set: a profit this report
    // shows that the close does not move into retained earnings is a
    // profit the owners never receive, and it compounds.
    const accounts = await this.accounts.findMany();
    const relevant = accounts.filter(
      (account) =>
        (account.type === 'REVENUE' || account.type === 'EXPENSE') &&
        account.systemRole !== PL_CLEARING_ROLE,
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

      // Operating vs. non-operating is `incomeStatementClass`, not the
      // account type — the same discriminator `buildIncomeStatement` uses,
      // so the two reports cannot disagree about which section a gain or a
      // financing cost belongs in.
      //
      // This replaces a sign test on the account's period movement, which
      // was how the retired `OTHER` type had to be bucketed: with no class
      // to consult, an account in a debit position for the period was
      // reported as an Other Expense at its magnitude. Reading the class
      // instead means an account stays in one section from period to
      // period, and an unusual movement shows up as a negative figure in
      // the section it belongs to rather than migrating to the other side
      // of the statement — which is the honest presentation, and the one
      // the Income Statement already gives. Net profit is arithmetically
      // identical under both.
      const nonOperating = account.incomeStatementClass === 'NON_OPERATING';

      if (account.type === 'REVENUE') {
        if (nonOperating) {
          otherIncomeLines.push({ ...line, amount: movement });
          totalOtherIncome = totalOtherIncome.plus(movement);
        } else {
          revenueLines.push({ ...line, amount: movement });
          totalRevenue = totalRevenue.plus(movement);
        }
      } else if (nonOperating) {
        otherExpenseLines.push({ ...line, amount: movement });
        totalOtherExpense = totalOtherExpense.plus(movement);
      } else {
        expenseLines.push({ ...line, amount: movement });
        totalExpense = totalExpense.plus(movement);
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
      throw new ValidationError('The start date comes after the end date. Swap the two.');
    }

    // `TAX_PAYABLE` is the jurisdiction-neutral role (AC-039): the core
    // never names a specific tax. It resolves to VAT Payable for this
    // business; a different jurisdiction's tax module binds it elsewhere
    // and this report needs no change.
    const vatPayableAccount = await this.resolver.resolve('TAX_PAYABLE');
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

import { Prisma } from '@prisma/client';
import type { AccountantPackDeps } from '../../../src/services/export-service/accountant-pack.js';

/**
 * Report objects for the pack assembler's own tests.
 *
 * ── Why these are cast rather than fully built ─────────────────────────
 *
 * The pack's flatteners read a SUBSET of each report — the Balance Sheet's
 * sections and its two tie-out verdicts, not its comparative figures — and
 * the reports themselves are large, actively-owned objects belonging to
 * other workstreams. Spelling every field of every one of them here would
 * make this file a second copy of six domain types, and every field added
 * to any of them would break tests that are not about that field.
 *
 * The cast is safe in the direction that matters. If a field a flattener
 * READS is renamed or removed, these fixtures stop supplying it and the
 * test fails on the undefined — which is exactly the breakage worth
 * catching. What the cast gives up is the ability to notice a field nobody
 * exports, which is not a thing these tests are for.
 *
 * The pack's WIRING against the real services is proven separately, over
 * HTTP, in test/api/export-routes.test.ts.
 */
function stub<T>(value: unknown): T {
  return value as T;
}

const D = (value: string) => new Prisma.Decimal(value);

export const PERIOD_START = new Date('2026-09-01T00:00:00.000Z');
export const PERIOD_END = new Date('2026-09-30T23:59:59.999Z');

function statementFigure(amount: string) {
  return { amount: D(amount), comparativeAmount: null, variance: null };
}

function statementHeader(overrides: Record<string, unknown> = {}) {
  return {
    statement: 'BALANCE_SHEET',
    title: 'Balance Sheet',
    basis: 'ACCRUAL',
    basisNote: 'Accrual basis.',
    asOf: PERIOD_END,
    comparativeAsOf: null,
    periodStart: PERIOD_START,
    periodEnd: PERIOD_END,
    comparativePeriodStart: null,
    comparativePeriodEnd: null,
    generatedAt: PERIOD_END,
    ...overrides,
  };
}

export function trialBalance(scope: 'ADJUSTED' | 'UNADJUSTED') {
  return {
    header: statementHeader({ statement: 'TRIAL_BALANCE', title: `${scope} Trial Balance` }),
    asOf: PERIOD_END,
    scope,
    lines: [
      {
        accountId: 'a1',
        accountCode: '1100',
        accountName: 'Cash at Bank',
        type: 'ASSET',
        debitBalance: D('7850.00'),
        creditBalance: D('0.00'),
        isAbnormal: false,
        abnormalExplanation: null,
      },
      {
        accountId: 'a2',
        accountCode: '2100',
        accountName: 'Trade Payables',
        type: 'LIABILITY',
        debitBalance: D('0.00'),
        creditBalance: D('7850.00'),
        isAbnormal: false,
        abnormalExplanation: null,
      },
    ],
    totalDebit: D('7850.00'),
    totalCredit: D('7850.00'),
    balanced: true,
    verdict: 'Balanced. Total debits of 7850.00 equal total credits of 7850.00.',
    limitations: {
      summary: 'A balanced trial balance proves one thing only.',
      cannotCatch: [
        { mistake: 'An entry left out entirely', whyItStillBalances: 'Both sides are missing.' },
      ],
      whatCatchesThem: 'Run the verification report.',
    },
  };
}

function section(title: string, lines: unknown[], total: string) {
  return { title, lines, total: statementFigure(total) };
}

export function financialStatements(overrides: { loansAvailable?: boolean } = {}) {
  return {
    balanceSheet: {
      header: statementHeader(),
      currentAssets: section(
        'Current Assets',
        [
          {
            accountId: 'a1',
            accountCode: '1100',
            accountName: 'Cash at Bank',
            figure: statementFigure('7850.00'),
            grossFigure: statementFigure('7850.00'),
            contraLines: [
              {
                accountId: 'a9',
                accountCode: '1590',
                accountName: 'Accumulated Depreciation',
                figure: statementFigure('-150.00'),
              },
            ],
            placement: 'CLASSIFIED',
          },
        ],
        '7850.00',
      ),
      nonCurrentAssets: section('Non-Current Assets', [], '0.00'),
      totalAssets: statementFigure('7850.00'),
      currentLiabilities: section('Current Liabilities', [], '7850.00'),
      longTermLiabilities: section('Long-Term Liabilities', [], '0.00'),
      totalLiabilities: statementFigure('7850.00'),
      loans: {
        available: overrides.loansAvailable ?? true,
        currentPortion: statementFigure('0.00'),
        longTermPortion: statementFigure('0.00'),
        total: statementFigure('0.00'),
        note: 'No loan balance, so there is nothing to split.',
      },
      equity: section('Equity', [], '0.00'),
      retainedEarningsBlock: statementFigure('0.00'),
      totalEquity: statementFigure('0.00'),
      totalLiabilitiesAndEquity: statementFigure('7850.00'),
      equation: {
        label: 'Assets = Liabilities + Equity',
        left: D('7850.00'),
        leftLabel: 'Total assets',
        right: D('7850.00'),
        rightLabel: 'Liabilities plus equity',
        difference: D('0.00'),
        agrees: true,
        verdict: 'The accounting equation holds.',
      },
      cashTieOut: {
        label: 'Cash agrees with the money locations',
        left: D('7850.00'),
        leftLabel: 'Cash on the Balance Sheet',
        right: D('7850.00'),
        rightLabel: 'Sum of money locations',
        difference: D('0.00'),
        agrees: true,
        verdict: 'Cash agrees.',
      },
    },
    incomeStatement: {
      header: statementHeader({ statement: 'INCOME_STATEMENT', title: 'Income Statement' }),
      revenue: section(
        'Revenue',
        [
          {
            accountId: 'a5',
            accountCode: '4100',
            accountName: 'Project Revenue',
            figure: statementFigure('12000.00'),
          },
        ],
        '12000.00',
      ),
      salesReturns: statementFigure('0.00'),
      salesDiscounts: statementFigure('0.00'),
      netSales: statementFigure('12000.00'),
      netSalesNote: 'Net sales are gross sales less returns and discounts.',
      costOfGoodsSold: section('Cost of Goods Sold', [], '0.00'),
      cogsNote: 'No inventory engine exists, so gross profit equals net sales.',
      grossProfit: statementFigure('12000.00'),
      grossProfitMargin: D('100.0'),
      operatingExpenses: section('Operating Expenses', [], '4000.00'),
      operatingIncome: statementFigure('8000.00'),
      otherIncome: section('Other Income', [], '0.00'),
      otherExpenses: section('Other Expenses', [], '0.00'),
      incomeBeforeTax: statementFigure('8000.00'),
      incomeTaxExpense: statementFigure('0.00'),
      incomeTaxNote: 'The line exists whether or not a tax module is enabled.',
      netIncome: statementFigure('8000.00'),
    },
    statementOfRetainedEarnings: {
      header: statementHeader({
        statement: 'STATEMENT_OF_RETAINED_EARNINGS',
        title: 'Statement of Retained Earnings',
      }),
      beginningRetainedEarnings: statementFigure('1000.00'),
      netIncome: statementFigure('8000.00'),
      distributions: statementFigure('500.00'),
      otherMovements: statementFigure('0.00'),
      endingRetainedEarnings: statementFigure('8500.00'),
      formula: '1000.00 + 8000.00 − 500.00 = 8500.00',
      rollForwardTiesOut: true,
      owners: [
        {
          founderId: 'f1',
          founderName: 'Maruf',
          beginningBalance: statementFigure('500.00'),
          earningsAllocated: statementFigure('4000.00'),
          distributions: statementFigure('250.00'),
          otherMovements: statementFigure('0.00'),
          endingBalance: statementFigure('4250.00'),
        },
      ],
      bridge: {
        fromStatement: 'INCOME_STATEMENT',
        fromPeriodStart: PERIOD_START,
        fromPeriodEnd: PERIOD_END,
        netIncomeConsumed: D('8000.00'),
        toStatement: 'BALANCE_SHEET',
        toAsOf: PERIOD_END,
        retainedEarningsProduced: D('8500.00'),
        explanation: 'This statement consumes net income and produces retained earnings.',
      },
      notes: ['Distributions are not an expense.', 'Retained earnings is not cash.'],
    },
    tieOuts: {
      netIncome: { agrees: true, verdict: 'Net income agrees across the statements.' },
      equityMovement: { agrees: true, verdict: 'The equity movement agrees.' },
      cash: { agrees: true, verdict: 'Cash agrees with the money locations.' },
      balanceSheet: { agrees: true, verdict: 'The Balance Sheet balances.' },
      allAgree: true,
    },
  };
}

function ledgerLine(overrides: Record<string, unknown> = {}) {
  return {
    lineId: 'l1',
    entryId: 'e1',
    referenceNumber: 'JE-2026-000001',
    entryDate: new Date('2026-09-05T00:00:00.000Z'),
    entryType: 'EXPENSE',
    reason: null,
    sourceType: null,
    sourceId: null,
    isAdjusting: false,
    isClosing: false,
    debit: D('0.00'),
    credit: D('3000.00'),
    movement: D('-3000.00'),
    runningBalance: D('7000.00'),
    counterAccounts: [{ accountId: 'a2', accountCode: '6100', accountName: 'Rent' }],
    isSplit: false,
    counterAccountSummary: 'Rent',
    ...overrides,
  };
}

export function generalLedger(options: { withAdjusting?: boolean; withClosing?: boolean } = {}) {
  const lines = [
    ledgerLine(),
    ...(options.withAdjusting
      ? [
          ledgerLine({
            lineId: 'l2',
            entryId: 'e2',
            referenceNumber: 'JE-2026-000002',
            entryDate: new Date('2026-09-30T00:00:00.000Z'),
            isAdjusting: true,
            reason: 'Monthly rent accrual',
            debit: D('0.00'),
            credit: D('500.00'),
            runningBalance: D('6500.00'),
            counterAccounts: [
              { accountId: 'a2', accountCode: '6100', accountName: 'Rent' },
              { accountId: 'a3', accountCode: '2300', accountName: 'VAT Payable' },
            ],
            isSplit: true,
            counterAccountSummary: 'Split — 2 accounts',
          }),
        ]
      : []),
    ...(options.withClosing
      ? [
          ledgerLine({
            lineId: 'l3',
            entryId: 'e3',
            referenceNumber: 'JE-2026-000003',
            entryDate: new Date('2026-09-30T00:00:00.000Z'),
            isClosing: true,
            reason: 'Close revenue into Income Summary',
            debit: D('100.00'),
            credit: D('0.00'),
            runningBalance: D('6600.00'),
          }),
        ]
      : []),
  ];

  return {
    header: {
      statement: 'GENERAL_LEDGER',
      title: 'General Ledger',
      basis: 'ACCRUAL',
      basisNote: 'Accrual basis.',
      periodStart: PERIOD_START,
      periodEnd: PERIOD_END,
      generatedAt: PERIOD_END,
    },
    periodStart: PERIOD_START,
    periodEnd: PERIOD_END,
    accounts: [
      {
        accountId: 'a1',
        accountCode: '1100',
        accountName: 'Cash at Bank',
        accountType: 'ASSET',
        normalBalance: 'DEBIT',
        openingBalance: D('10000.00'),
        lines,
        totalDebits: D('100.00'),
        totalCredits: D('3500.00'),
        netMovement: D('-3400.00'),
        closingBalance: D('6600.00'),
        reconciles: true,
      },
    ],
    totalDebits: D('3600.00'),
    totalCredits: D('3600.00'),
    crossFootDifference: D('0.00'),
    crossFootAgrees: true,
    crossFootVerdict: 'Cross-foots.',
    accountsWithActivity: 1,
    allAccountsReconcile: true,
  };
}

export function clientDueReport() {
  return {
    companyTotalDue: D('5000.00'),
    overdueTotal: D('1200.00'),
    aging: [
      { label: 'CURRENT', amount: D('3800.00') },
      { label: '1-30', amount: D('1200.00') },
    ],
    clients: [
      {
        client: { id: 'c1', name: 'Rahim Traders' },
        totalDue: D('5000.00'),
        invoices: [
          {
            invoice: {
              id: 'i1',
              invoiceNumber: 'INV-2026-000001',
              dueDate: new Date('2026-09-15T00:00:00.000Z'),
            },
            totalAmount: D('5000.00'),
            totalReceived: D('0.00'),
            outstandingAmount: D('5000.00'),
            status: 'UNPAID',
            overdue: true,
            paymentPercentage: 0,
          },
        ],
      },
    ],
  };
}

export function vendorDueReport() {
  return {
    companyTotalDue: D('900.00'),
    overdueTotal: D('0.00'),
    aging: [{ label: 'CURRENT', amount: D('900.00') }],
    vendors: [
      {
        vendor: { id: 'v1', name: 'Karim Supplies' },
        totalDue: D('900.00'),
        bills: [
          {
            bill: {
              id: 'b1',
              billNumber: 'BILL-2026-000001',
              dueDate: new Date('2026-10-15T00:00:00.000Z'),
            },
            totalAmount: D('900.00'),
            totalPaid: D('0.00'),
            outstandingAmount: D('900.00'),
            status: 'UNPAID',
            overdue: false,
          },
        ],
      },
    ],
  };
}

export function verificationReport() {
  return {
    generatedAt: '2026-09-30T10:00:00.000Z',
    overallStatus: 'PASS',
    headline: 'Your books are internally consistent.',
    summary: 'Every check the engine runs passed.',
    passed: 8,
    failed: 0,
    warnings: 0,
    findings: [
      {
        id: 'journal-entries-balanced',
        status: 'PASS',
        title: 'Every record has two matching sides',
        plainLanguage: 'Every transaction accounts for both sides of the money.',
      },
    ],
    limitations: [
      'This report cannot tell you whether an entry was recorded against the right category.',
    ],
  };
}

/**
 * The as-at date each aging report was ASKED for.
 *
 * These stubs return the same figures whatever date they are given: what
 * an as-at date DOES to an aging report belongs to the due-tracking
 * services and is proven in their suites. What is only provable here is
 * which date the pack asks for — and a test reading only the figures that
 * came back could not tell a report asked for the period end from one
 * asked for today.
 */
export interface AgingRequests {
  clientDueAsOf?: Date;
  vendorDueAsOf?: Date;
}

export interface FixtureOptions {
  failing?: ('trialBalance' | 'statements' | 'ledger' | 'arAging' | 'apAging' | 'verification')[];
  withAdjusting?: boolean;
  withClosing?: boolean;
  loansAvailable?: boolean;
  /** Filled in with the as-at date each aging report was asked for. */
  record?: AgingRequests;
}

/** A full set of pack dependencies, with any named member made to throw so
 * the UNAVAILABLE path can be exercised. */
export function packDeps(options: FixtureOptions = {}): AccountantPackDeps {
  const fails = new Set(options.failing ?? []);
  const boom = (what: string) => async () => {
    throw new Error(`${what} blew up`);
  };

  return {
    reports: stub({
      getTrialBalance: fails.has('trialBalance')
        ? boom('Trial balance')
        : async (input: { scope?: 'ADJUSTED' | 'UNADJUSTED' }) =>
            trialBalance(input.scope ?? 'ADJUSTED'),
      getFinancialStatements: fails.has('statements')
        ? boom('Financial statements')
        : async () =>
            financialStatements(
              options.loansAvailable === undefined
                ? {}
                : { loansAvailable: options.loansAvailable },
            ),
    }),
    ledger: stub({
      getGeneralLedger: fails.has('ledger')
        ? boom('General ledger')
        : async () =>
            generalLedger({
              ...(options.withAdjusting ? { withAdjusting: true } : {}),
              ...(options.withClosing ? { withClosing: true } : {}),
            }),
    }),
    clientDue: stub({
      getClientDueReport: fails.has('arAging')
        ? boom('AR aging')
        : async (asOf?: Date) => {
            if (options.record) options.record.clientDueAsOf = asOf;
            return clientDueReport();
          },
    }),
    vendorDue: stub({
      getVendorDueReport: fails.has('apAging')
        ? boom('AP aging')
        : async (asOf?: Date) => {
            if (options.record) options.record.vendorDueAsOf = asOf;
            return vendorDueReport();
          },
    }),
    verification: stub({
      run: fails.has('verification') ? boom('Verification') : async () => verificationReport(),
    }),
  };
}

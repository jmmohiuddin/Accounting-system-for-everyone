import { AccountType } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  toBalanceSheetDto,
  toBasisComparisonDto,
  toCashFlowStatementDto,
  toFinancialStatementsDto,
  toFounderEquityStatementDto,
  toIncomeStatementDto,
  toProfitAndLossDto,
  toStatementOfRetainedEarningsDto,
  toTrialBalanceDto,
  toVatSummaryDto,
} from '../api-contracts/report.js';
import { toAccountLedgerDto, toGeneralLedgerDto } from '../api-contracts/ledger.js';
import { reportService } from '../services/report-service/report.service.js';
import { ledgerService } from '../services/report-service/ledger.js';
import {
  AccountLedgerDtoSchema,
  BasisComparisonDtoSchema,
  CashFlowStatementDtoSchema,
  GeneralLedgerDtoSchema,
  BalanceSheetDtoSchema,
  FinancialStatementsDtoSchema,
  FounderEquityStatementDtoSchema,
  IncomeStatementDtoSchema,
  ProfitAndLossDtoSchema,
  StatementOfRetainedEarningsDtoSchema,
  TrialBalanceDtoSchema,
  UuidString,
  VatSummaryDtoSchema,
} from './shared-schemas.js';

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

/**
 * FR-155 / TR-RPT-03 — the basis a caller is asking for.
 *
 * Optional, defaulting to ACCRUAL on the service side rather than here, so
 * that "no basis given" reaches the builder as the absence it is and every
 * existing caller keeps the behaviour it already had.
 *
 * Declared once and applied to every statement endpoint, INCLUDING the three
 * that refuse `CASH`. Accepting the parameter and refusing the value with a
 * sentence explaining why is a better answer than a 400 from schema
 * validation saying `basis` is not a permitted query parameter — the first
 * teaches what a basis is and does, the second reads as a bug.
 */
const BasisQuery = z.enum(['ACCRUAL', 'CASH']).optional();

function startOfUtcDay(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

function endOfUtcDay(dateOnly: string): Date {
  return new Date(`${dateOnly}T23:59:59.999Z`);
}

/** Every statement covering a PERIOD takes the same four query parameters —
 * a period, and optionally a comparative period (FR-152). Declared once so
 * the Income Statement and the Statement of Retained Earnings cannot drift
 * into accepting subtly different things. */
const PeriodQuery = z.object({
  startDate: DateOnly,
  endDate: DateOnly,
  comparativeStartDate: DateOnly.optional(),
  comparativeEndDate: DateOnly.optional(),
  basis: BasisQuery,
});

function toPeriodInput(query: z.infer<typeof PeriodQuery>) {
  return {
    startDate: startOfUtcDay(query.startDate),
    endDate: endOfUtcDay(query.endDate),
    ...(query.comparativeStartDate
      ? { comparativeStartDate: startOfUtcDay(query.comparativeStartDate) }
      : {}),
    ...(query.comparativeEndDate
      ? { comparativeEndDate: endOfUtcDay(query.comparativeEndDate) }
      : {}),
    ...(query.basis ? { basis: query.basis } : {}),
  };
}

export default async function reportRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/reports/trial-balance',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary: 'Trial balance as of any date, unadjusted or adjusted (FR-60…FR-63)',
        description:
          'Every balance is derived from the journal at read time. The response carries the ' +
          'explicit balanced/not-balanced verdict (FR-60), flags abnormal balances with an ' +
          'explanation of what one usually means in that account type (FR-62), and states ' +
          'what a trial balance cannot catch (FR-63).',
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          asOf: DateOnly.optional(),
          scope: z.enum(['ADJUSTED', 'UNADJUSTED']).optional(),
          basis: BasisQuery,
        }),
        response: { 200: TrialBalanceDtoSchema },
      },
    },
    async (request) =>
      toTrialBalanceDto(
        await reportService.getTrialBalance({
          ...(request.query.asOf ? { asOf: endOfUtcDay(request.query.asOf) } : {}),
          ...(request.query.scope ? { scope: request.query.scope } : {}),
          ...(request.query.basis ? { basis: request.query.basis } : {}),
        }),
      ),
  );

  r.get(
    '/reports/balance-sheet',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary: 'Balance Sheet as of any date, with an optional comparative column (FR-150)',
        description:
          'Sections by liquidity class, contra accounts netted against their companion, the ' +
          'loan current-vs-long-term split (FR-151), and a footer that asserts ' +
          'Assets = Liabilities + Equity explicitly rather than leaving the reader to add up.',
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          asOf: DateOnly,
          comparativeAsOf: DateOnly.optional(),
          basis: BasisQuery,
        }),
        response: { 200: BalanceSheetDtoSchema },
      },
    },
    async (request) =>
      toBalanceSheetDto(
        await reportService.getBalanceSheet({
          asOf: endOfUtcDay(request.query.asOf),
          ...(request.query.comparativeAsOf
            ? { comparativeAsOf: endOfUtcDay(request.query.comparativeAsOf) }
            : {}),
          ...(request.query.basis ? { basis: request.query.basis } : {}),
        }),
      ),
  );

  r.get(
    '/reports/income-statement',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary:
          'Income Statement for any period, on either basis, with an optional comparative ' +
          'period (FR-152, FR-155)',
        description:
          'Revenue → COGS → Gross Profit → Operating Expenses → Operating Income → Other ' +
          'Income → Other Expenses → Income Tax Expense → Net Income (AC-158). Gross margin ' +
          'is computed on NET sales (AC-172). `basis=CASH` re-times revenue to what was ' +
          'received and expense to what was paid (TR-RPT-03), excludes depreciation entirely, ' +
          'and reports NO gross profit line — the header states the basis that was actually ' +
          'applied, and `cashBasis` states what the filter did and what it could not do.',
        security: [{ bearerAuth: [] }],
        querystring: PeriodQuery,
        response: { 200: IncomeStatementDtoSchema },
      },
    },
    async (request) =>
      toIncomeStatementDto(await reportService.getIncomeStatement(toPeriodInput(request.query))),
  );

  /**
   * FR-154 — the Cash Flow Statement, in BOTH presentations.
   *
   * One endpoint returning both, rather than a `presentation` parameter,
   * because the requirement is that the two are "generated from the same
   * classified ledger data" and produce an identical net change in cash
   * (TR-RPT-01). An endpoint that served one at a time could not assert
   * that, and a client comparing two separately-fetched responses would be
   * comparing two moments as well as two presentations. Which one a reader
   * SEES is a presentation choice the client makes — direct by default,
   * indirect in Accounting Mode — and it costs no second request.
   */
  r.get(
    '/reports/cash-flow',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary: 'Cash Flow Statement for any period, both presentations (FR-154)',
        description:
          'Operating, investing and financing sections, beginning and ending cash, and the net ' +
          'change — derived twice over the same books by two routes that share nothing. The ' +
          'direct presentation classifies cash-affecting journal lines by the counter-account ' +
          "of each non-cash leg; the indirect one starts from the period's net income and " +
          'reconciles it using account movements alone. The response asserts that they agree ' +
          '(TR-RPT-01), that beginning cash plus the change equals ending cash, and that ending ' +
          'cash equals the sum of the money locations (TR-RPT-02, INV-10). `basis=CASH` is ' +
          'refused with the reason: every figure here is already money that moved.',
        security: [{ bearerAuth: [] }],
        querystring: PeriodQuery,
        response: { 200: CashFlowStatementDtoSchema },
      },
    },
    async (request) =>
      toCashFlowStatementDto(
        await reportService.getCashFlowStatement(toPeriodInput(request.query)),
      ),
  );

  r.get(
    '/reports/retained-earnings',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary: 'Statement of Retained Earnings — the bridge between the other two (FR-153)',
        description:
          'Beginning retained earnings + net income − distributions = ending retained ' +
          'earnings (F-10), per owner as well as company-wide, with the bridge to the Income ' +
          'Statement it consumes and the Balance Sheet it feeds stated explicitly (AC-165).',
        security: [{ bearerAuth: [] }],
        querystring: PeriodQuery,
        response: { 200: StatementOfRetainedEarningsDtoSchema },
      },
    },
    async (request) =>
      toStatementOfRetainedEarningsDto(
        await reportService.getStatementOfRetainedEarnings(toPeriodInput(request.query)),
      ),
  );

  r.get(
    '/reports/financial-statements',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary: 'All three statements together, with their cross-statement tie-outs (FR-158)',
        description:
          'Derived from one ledger at one moment, so the tie-outs mean something: net income ' +
          'agrees across the Income Statement, the Statement of Retained Earnings and the ' +
          'Balance Sheet equity movement, and ending cash equals the sum of money locations ' +
          '(INV-10). The Balance Sheet is dated at the end of the period unless ' +
          'balanceSheetAsOf says otherwise.',
        security: [{ bearerAuth: [] }],
        querystring: PeriodQuery.extend({
          balanceSheetAsOf: DateOnly.optional(),
          comparativeBalanceSheetAsOf: DateOnly.optional(),
        }),
        response: { 200: FinancialStatementsDtoSchema },
      },
    },
    async (request) =>
      toFinancialStatementsDto(
        await reportService.getFinancialStatements({
          ...toPeriodInput(request.query),
          ...(request.query.balanceSheetAsOf
            ? { balanceSheetAsOf: endOfUtcDay(request.query.balanceSheetAsOf) }
            : {}),
          ...(request.query.comparativeBalanceSheetAsOf
            ? {
                comparativeBalanceSheetAsOf: endOfUtcDay(request.query.comparativeBalanceSheetAsOf),
              }
            : {}),
        }),
      ),
  );

  /**
   * FR-156 — the same period on both bases, side by side, with the
   * differences itemized.
   *
   * Its own endpoint rather than a mode of `/reports/income-statement`,
   * because what it returns is not an Income Statement: it is the
   * RECONCILIATION between two of them, and the reconciliation is the part
   * that carries the requirement ("this is the screen that teaches the
   * concept"). Both statements come back inside it, so a client can render
   * either column in full without a second request.
   *
   * No `basis` parameter, deliberately. Asking this endpoint for one basis
   * is asking it not to be itself.
   */
  r.get(
    '/reports/basis-comparison',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary: 'Cash basis and accrual basis for one period, with the differences named (FR-156)',
        description:
          'Both columns are produced by ONE Income Statement builder over ONE ledger, with only ' +
          'the basis differing — so the gap between them measures accounting and not two ' +
          'implementations. Every difference and every explanation is computed here (A6): the ' +
          'reconciliation names five parts and they sum to the net income difference exactly.',
        security: [{ bearerAuth: [] }],
        // `basis` is omitted from the schema, not merely ignored: asking this
        // endpoint for one basis is asking it not to be itself, and a
        // parameter silently accepted and discarded is worse than one
        // refused.
        querystring: PeriodQuery.omit({ basis: true }).strict(),
        response: { 200: BasisComparisonDtoSchema },
      },
    },
    async (request) =>
      toBasisComparisonDto(await reportService.getBasisComparison(toPeriodInput(request.query))),
  );

  // ── The ledger (FR-50…FR-53) ─────────────────────────────────────────
  //
  // Both routes take a PERIOD and nothing else optional about the dates: a
  // ledger without a start date has no opening balance, and a ledger
  // without an opening balance cannot show that its running balance is
  // right. That is the whole point of the report.
  //
  // The account is a PARAMETER, never a code this route knows (R-11).

  r.get(
    '/reports/ledger/:accountId',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary: "One account's ledger for a period, with running balances (FR-50, FR-51)",
        description:
          'Opening balance, every posting to the account in date order with the counter-account ' +
          'it was against and a RUNNING BALANCE, and the closing balance. Every figure is ' +
          'derived here, including the running balance — a total accumulated in the browser is ' +
          'right on an unfiltered page and silently wrong on any other. The response also ' +
          'carries the T-account form of the same period (FR-51) and a reconciliation stating ' +
          'in words whether opening plus movements equals closing (R-06). Where an entry has ' +
          'more than one counter-account, all of them are listed and the line says it is a ' +
          'split rather than naming one of them arbitrarily.',
        security: [{ bearerAuth: [] }],
        params: z.object({ accountId: UuidString }),
        querystring: z.object({ startDate: DateOnly, endDate: DateOnly }),
        response: { 200: AccountLedgerDtoSchema },
      },
    },
    async (request) =>
      toAccountLedgerDto(
        await ledgerService.getAccountLedger({
          accountId: request.params.accountId,
          startDate: startOfUtcDay(request.query.startDate),
          endDate: endOfUtcDay(request.query.endDate),
        }),
      ),
  );

  r.get(
    '/reports/general-ledger',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary: 'Every account, every posting, for a period (FR-52)',
        description:
          'The cross-account view of the same ledger: one section per account with its own ' +
          'opening balance, running balances and closing balance, plus the period cross-foot ' +
          '— total debits against total credits across the whole chart, which must agree ' +
          'because every entry balances by itself. Accounts with no opening balance and no ' +
          'posting in the period are left out unless includeEmptyAccounts is set.',
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          startDate: DateOnly,
          endDate: DateOnly,
          accountId: z.union([UuidString, z.array(UuidString)]).optional(),
          type: z.nativeEnum(AccountType).optional(),
          includeEmptyAccounts: z.coerce.boolean().optional(),
        }),
        response: { 200: GeneralLedgerDtoSchema },
      },
    },
    async (request) => {
      const { accountId } = request.query;
      const accountIds = accountId === undefined ? undefined : [accountId].flat();
      return toGeneralLedgerDto(
        await ledgerService.getGeneralLedger({
          startDate: startOfUtcDay(request.query.startDate),
          endDate: endOfUtcDay(request.query.endDate),
          ...(accountIds ? { accountIds } : {}),
          ...(request.query.type ? { type: request.query.type } : {}),
          ...(request.query.includeEmptyAccounts !== undefined
            ? { includeEmptyAccounts: request.query.includeEmptyAccounts }
            : {}),
        }),
      );
    },
  );

  r.get(
    '/reports/founder-equity/:founderId',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary: "A founder's equity statement (Capital + Profit Share, running balances)",
        security: [{ bearerAuth: [] }],
        params: z.object({ founderId: UuidString }),
        response: { 200: FounderEquityStatementDtoSchema },
      },
    },
    async (request) =>
      toFounderEquityStatementDto(
        await reportService.getFounderEquityStatement(request.params.founderId),
      ),
  );

  r.get(
    '/reports/profit-and-loss',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary: 'Profit & Loss for a founder-chosen period (Architecture §26)',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ startDate: DateOnly, endDate: DateOnly }),
        response: { 200: ProfitAndLossDtoSchema },
      },
    },
    async (request) =>
      toProfitAndLossDto(
        await reportService.getProfitAndLoss(
          startOfUtcDay(request.query.startDate),
          endOfUtcDay(request.query.endDate),
        ),
      ),
  );

  r.get(
    '/reports/vat-summary',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['reports'],
        summary: 'VAT collected in a chosen period, plus the current VAT Payable balance',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ startDate: DateOnly, endDate: DateOnly }),
        response: { 200: VatSummaryDtoSchema },
      },
    },
    async (request) =>
      toVatSummaryDto(
        await reportService.getVatSummary(
          startOfUtcDay(request.query.startDate),
          endOfUtcDay(request.query.endDate),
        ),
      ),
  );
}

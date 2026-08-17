import type {
  AccountLedgerDto,
  AccountType,
  BalanceSheetDto,
  BasisComparisonDto,
  CashFlowStatementDto,
  GeneralLedgerDto,
  FinancialStatementsDto,
  FounderEquityStatementDto,
  IncomeStatementDto,
  ProfitAndLossDto,
  ReportBasisDto,
  StatementOfRetainedEarningsDto,
  TrialBalanceDto,
  TrialBalanceScopeDto,
  VatSummaryDto,
} from '@nfos/shared';
import { request } from '../http.js';

/** Every statement covering a PERIOD takes the same four parameters — a
 * period, and optionally a comparative period (FR-152) — mirroring the
 * API's own shared `PeriodQuery` so the two cannot drift apart. */
export interface StatementPeriodParams {
  startDate: string;
  endDate: string;
  comparativeStartDate?: string;
  comparativeEndDate?: string;
  /**
   * FR-155. Omitted means ACCRUAL — the basis the books are kept on, and
   * what every caller that predates this parameter already meant.
   *
   * `CASH` is accepted by the Income Statement and REFUSED, with a reason, by
   * the Balance Sheet, the Trial Balance, the Statement of Retained Earnings
   * and the combined set: what a business owns and owes on a day is the same
   * fact on either basis, so there is no filter to apply and the server will
   * not stamp one it did not.
   */
  basis?: ReportBasisDto;
}

export function getTrialBalance(
  params: { asOf?: string; scope?: TrialBalanceScopeDto; basis?: ReportBasisDto } = {},
): Promise<TrialBalanceDto> {
  return request<TrialBalanceDto>('/reports/trial-balance', {
    query: { asOf: params.asOf, scope: params.scope, basis: params.basis },
  });
}

export function getBalanceSheet(params: {
  asOf: string;
  comparativeAsOf?: string;
  basis?: ReportBasisDto;
}): Promise<BalanceSheetDto> {
  return request<BalanceSheetDto>('/reports/balance-sheet', {
    query: {
      asOf: params.asOf,
      comparativeAsOf: params.comparativeAsOf,
      basis: params.basis,
    },
  });
}

export function getIncomeStatement(params: StatementPeriodParams): Promise<IncomeStatementDto> {
  return request<IncomeStatementDto>('/reports/income-statement', { query: { ...params } });
}

/**
 * FR-154 — the Cash Flow Statement, in both presentations.
 *
 * One request returns both. The requirement is that they come from the same
 * classified data and agree on the net change in cash, and two requests
 * would fetch two moments as well as two presentations — so which one the
 * reader SEES is a choice the page makes, at no cost.
 *
 * `basis=CASH` is accepted by the parameter and refused by the server with a
 * sentence explaining why: every figure here is already money that moved.
 */
export function getCashFlow(params: StatementPeriodParams): Promise<CashFlowStatementDto> {
  return request<CashFlowStatementDto>('/reports/cash-flow', { query: { ...params } });
}

/**
 * FR-156 — the same period on both bases, with the differences itemized.
 *
 * Takes no `basis`, deliberately: asking this endpoint for one basis is
 * asking it not to be itself, and the API refuses the parameter rather than
 * accepting and discarding it.
 *
 * Every difference and every explanation on the response is computed by the
 * server (A6). Nothing in this app subtracts one column from the other.
 */
export function getBasisComparison(
  params: Omit<StatementPeriodParams, 'basis'>,
): Promise<BasisComparisonDto> {
  return request<BasisComparisonDto>('/reports/basis-comparison', { query: { ...params } });
}

export function getRetainedEarnings(
  params: StatementPeriodParams,
): Promise<StatementOfRetainedEarningsDto> {
  return request<StatementOfRetainedEarningsDto>('/reports/retained-earnings', {
    query: { ...params },
  });
}

export function getFinancialStatements(
  params: StatementPeriodParams & {
    balanceSheetAsOf?: string;
    comparativeBalanceSheetAsOf?: string;
  },
): Promise<FinancialStatementsDto> {
  return request<FinancialStatementsDto>('/reports/financial-statements', { query: { ...params } });
}

/**
 * The ledger (FR-50…FR-53).
 *
 * Both take a PERIOD and neither takes an "as at" date: a ledger with no
 * start has no opening balance, and without an opening balance the running
 * balance it prints cannot be shown to be right. The API refuses the same
 * shape, so the two sides cannot drift.
 */
export interface LedgerPeriodParams {
  startDate: string;
  endDate: string;
}

export function getAccountLedger(
  accountId: string,
  params: LedgerPeriodParams,
): Promise<AccountLedgerDto> {
  return request<AccountLedgerDto>(`/reports/ledger/${accountId}`, { query: { ...params } });
}

export interface GeneralLedgerParams extends LedgerPeriodParams {
  accountId?: string;
  type?: AccountType;
  includeEmptyAccounts?: boolean;
}

export function getGeneralLedger(params: GeneralLedgerParams): Promise<GeneralLedgerDto> {
  return request<GeneralLedgerDto>('/reports/general-ledger', { query: { ...params } });
}

export function getFounderEquityStatement(founderId: string): Promise<FounderEquityStatementDto> {
  return request<FounderEquityStatementDto>(`/reports/founder-equity/${founderId}`);
}

export function getProfitAndLoss(startDate: string, endDate: string): Promise<ProfitAndLossDto> {
  return request<ProfitAndLossDto>('/reports/profit-and-loss', { query: { startDate, endDate } });
}

export function getVatSummary(startDate: string, endDate: string): Promise<VatSummaryDto> {
  return request<VatSummaryDto>('/reports/vat-summary', { query: { startDate, endDate } });
}

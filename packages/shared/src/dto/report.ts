import type { IsoDateString, MoneyString } from '../common.js';
import type { AccountType, JournalEntryType } from '../enums.js';

export interface TrialBalanceLineDto {
  accountCode: string;
  accountName: string;
  type: AccountType;
  debitBalance: MoneyString;
  creditBalance: MoneyString;
}

export interface TrialBalanceDto {
  asOf: IsoDateString;
  lines: TrialBalanceLineDto[];
  totalDebit: MoneyString;
  totalCredit: MoneyString;
  balanced: boolean;
}

export interface FounderEquityStatementLineDto {
  date: IsoDateString;
  referenceNumber: string;
  entryType: JournalEntryType;
  amount: MoneyString;
  runningBalance: MoneyString;
}

export interface FounderEquityStatementDto {
  founderId: string;
  founderName: string;
  capitalEntries: FounderEquityStatementLineDto[];
  profitShareEntries: FounderEquityStatementLineDto[];
  closingCapital: MoneyString;
  closingProfitShare: MoneyString;
}

export interface ProfitAndLossLineDto {
  accountCode: string;
  accountName: string;
  amount: MoneyString;
}

/**
 * Computed directly from Revenue/Expense/Other account movements for the
 * period (Architecture §26, founder decisions 2026-07-27) — never from
 * Profit Share balances or the P&L clearing account, both deliberately
 * independent of the (currently unwired) Profit/Loss Allocation sweep.
 */
export interface ProfitAndLossDto {
  startDate: IsoDateString;
  endDate: IsoDateString;
  revenueLines: ProfitAndLossLineDto[];
  totalRevenue: MoneyString;
  expenseLines: ProfitAndLossLineDto[];
  totalExpense: MoneyString;
  operatingProfit: MoneyString;
  otherIncomeLines: ProfitAndLossLineDto[];
  totalOtherIncome: MoneyString;
  otherExpenseLines: ProfitAndLossLineDto[];
  totalOtherExpense: MoneyString;
  netProfit: MoneyString;
}

/** Tax/VAT Tracking (Architecture M14, founder decision 2026-08-10) — V1
 * minimal scope. `vatCollected` is `2300 VAT Payable`'s movement for the
 * chosen period; `vatPayableBalance` is that account's current
 * since-inception balance. Both figures come straight from the backend's
 * existing Balance Engine primitives — nothing here is computed by the
 * frontend. */
export interface VatSummaryDto {
  startDate: IsoDateString;
  endDate: IsoDateString;
  vatCollected: MoneyString;
  vatPayableBalance: MoneyString;
}

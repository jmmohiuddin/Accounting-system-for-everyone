import type {
  FounderEquityStatementDto,
  FounderEquityStatementLineDto,
  ProfitAndLossDto,
  ProfitAndLossLineDto,
  TrialBalanceDto,
  TrialBalanceLineDto,
  VatSummaryDto,
} from '@nfos/shared';
import type {
  FounderEquityStatement,
  FounderEquityStatementLine,
  ProfitAndLossLine,
  ProfitAndLossReport,
  TrialBalanceLine,
  TrialBalanceReport,
  VatSummaryReport,
} from '../services/report-service/types.js';
import { toIsoString, toMoneyString } from './common.js';

export type {
  FounderEquityStatementDto,
  FounderEquityStatementLineDto,
  ProfitAndLossDto,
  ProfitAndLossLineDto,
  TrialBalanceDto,
  TrialBalanceLineDto,
  VatSummaryDto,
};

function toTrialBalanceLineDto(line: TrialBalanceLine): TrialBalanceLineDto {
  return {
    accountCode: line.accountCode,
    accountName: line.accountName,
    type: line.type,
    debitBalance: toMoneyString(line.debitBalance),
    creditBalance: toMoneyString(line.creditBalance),
  };
}

export function toTrialBalanceDto(report: TrialBalanceReport): TrialBalanceDto {
  return {
    asOf: toIsoString(report.asOf),
    lines: report.lines.map(toTrialBalanceLineDto),
    totalDebit: toMoneyString(report.totalDebit),
    totalCredit: toMoneyString(report.totalCredit),
    balanced: report.balanced,
  };
}

function toFounderEquityStatementLineDto(
  line: FounderEquityStatementLine,
): FounderEquityStatementLineDto {
  return {
    date: toIsoString(line.date),
    referenceNumber: line.referenceNumber,
    entryType: line.entryType,
    amount: toMoneyString(line.amount),
    runningBalance: toMoneyString(line.runningBalance),
  };
}

export function toFounderEquityStatementDto(
  statement: FounderEquityStatement,
): FounderEquityStatementDto {
  return {
    founderId: statement.founderId,
    founderName: statement.founderName,
    capitalEntries: statement.capitalEntries.map(toFounderEquityStatementLineDto),
    profitShareEntries: statement.profitShareEntries.map(toFounderEquityStatementLineDto),
    closingCapital: toMoneyString(statement.closingCapital),
    closingProfitShare: toMoneyString(statement.closingProfitShare),
  };
}

function toProfitAndLossLineDto(line: ProfitAndLossLine): ProfitAndLossLineDto {
  return {
    accountCode: line.accountCode,
    accountName: line.accountName,
    amount: toMoneyString(line.amount),
  };
}

export function toProfitAndLossDto(report: ProfitAndLossReport): ProfitAndLossDto {
  return {
    startDate: toIsoString(report.startDate),
    endDate: toIsoString(report.endDate),
    revenueLines: report.revenueLines.map(toProfitAndLossLineDto),
    totalRevenue: toMoneyString(report.totalRevenue),
    expenseLines: report.expenseLines.map(toProfitAndLossLineDto),
    totalExpense: toMoneyString(report.totalExpense),
    operatingProfit: toMoneyString(report.operatingProfit),
    otherIncomeLines: report.otherIncomeLines.map(toProfitAndLossLineDto),
    totalOtherIncome: toMoneyString(report.totalOtherIncome),
    otherExpenseLines: report.otherExpenseLines.map(toProfitAndLossLineDto),
    totalOtherExpense: toMoneyString(report.totalOtherExpense),
    netProfit: toMoneyString(report.netProfit),
  };
}

export function toVatSummaryDto(report: VatSummaryReport): VatSummaryDto {
  return {
    startDate: toIsoString(report.startDate),
    endDate: toIsoString(report.endDate),
    vatCollected: toMoneyString(report.vatCollected),
    vatPayableBalance: toMoneyString(report.vatPayableBalance),
  };
}

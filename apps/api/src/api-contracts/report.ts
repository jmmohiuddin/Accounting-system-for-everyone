import type {
  FounderEquityStatementDto,
  FounderEquityStatementLineDto,
  TrialBalanceDto,
  TrialBalanceLineDto,
} from '@nfos/shared';
import type {
  FounderEquityStatement,
  FounderEquityStatementLine,
  TrialBalanceLine,
  TrialBalanceReport,
} from '../services/report-service/types.js';
import { toIsoString, toMoneyString } from './common.js';

export type {
  FounderEquityStatementDto,
  FounderEquityStatementLineDto,
  TrialBalanceDto,
  TrialBalanceLineDto,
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

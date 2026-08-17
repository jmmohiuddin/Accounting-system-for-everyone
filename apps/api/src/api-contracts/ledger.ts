import type {
  AccountLedgerDto,
  GeneralLedgerAccountDto,
  GeneralLedgerDto,
  LedgerCounterAccountDto,
  LedgerHeaderDto,
  LedgerLineDto,
  LedgerReconciliationDto,
  TAccountDto,
  TAccountSideLineDto,
} from '@nfos/shared';
import type {
  AccountLedgerReport,
  GeneralLedgerAccount,
  GeneralLedgerReport,
  LedgerCounterAccount,
  LedgerEntryLine,
  LedgerHeader,
  LedgerReconciliation,
  TAccount,
  TAccountSideLine,
} from '../services/report-service/ledger.js';
import { toIsoString, toMoneyString } from './common.js';

export type {
  AccountLedgerDto,
  GeneralLedgerAccountDto,
  GeneralLedgerDto,
  LedgerCounterAccountDto,
  LedgerHeaderDto,
  LedgerLineDto,
  LedgerReconciliationDto,
  TAccountDto,
  TAccountSideLineDto,
};

function toLedgerHeaderDto(header: LedgerHeader): LedgerHeaderDto {
  return {
    statement: header.statement,
    title: header.title,
    basis: header.basis,
    basisNote: header.basisNote,
    periodStart: toIsoString(header.periodStart),
    periodEnd: toIsoString(header.periodEnd),
    generatedAt: toIsoString(header.generatedAt),
  };
}

function toCounterAccountDto(counter: LedgerCounterAccount): LedgerCounterAccountDto {
  return {
    accountId: counter.accountId,
    accountCode: counter.accountCode,
    accountName: counter.accountName,
  };
}

function toLedgerLineDto(line: LedgerEntryLine): LedgerLineDto {
  return {
    lineId: line.lineId,
    entryId: line.entryId,
    referenceNumber: line.referenceNumber,
    entryDate: toIsoString(line.entryDate),
    entryType: line.entryType,
    reason: line.reason,
    sourceType: line.sourceType,
    sourceId: line.sourceId,
    isAdjusting: line.isAdjusting,
    isClosing: line.isClosing,
    debit: toMoneyString(line.debit),
    credit: toMoneyString(line.credit),
    movement: toMoneyString(line.movement),
    runningBalance: toMoneyString(line.runningBalance),
    counterAccounts: line.counterAccounts.map(toCounterAccountDto),
    isSplit: line.isSplit,
    counterAccountSummary: line.counterAccountSummary,
  };
}

function toReconciliationDto(reconciliation: LedgerReconciliation): LedgerReconciliationDto {
  return {
    openingBalance: toMoneyString(reconciliation.openingBalance),
    totalDebits: toMoneyString(reconciliation.totalDebits),
    totalCredits: toMoneyString(reconciliation.totalCredits),
    netMovement: toMoneyString(reconciliation.netMovement),
    closingBalance: toMoneyString(reconciliation.closingBalance),
    independentClosingBalance: toMoneyString(reconciliation.independentClosingBalance),
    difference: toMoneyString(reconciliation.difference),
    reconciles: reconciliation.reconciles,
    verdict: reconciliation.verdict,
  };
}

function toTAccountSideLineDto(line: TAccountSideLine): TAccountSideLineDto {
  return {
    label: line.label,
    amount: toMoneyString(line.amount),
    entryId: line.entryId,
    entryDate: line.entryDate ? toIsoString(line.entryDate) : null,
    referenceNumber: line.referenceNumber,
  };
}

function toTAccountDto(tAccount: TAccount): TAccountDto {
  return {
    accountId: tAccount.accountId,
    accountCode: tAccount.accountCode,
    accountName: tAccount.accountName,
    accountType: tAccount.accountType,
    normalBalance: tAccount.normalBalance,
    debits: tAccount.debits.map(toTAccountSideLineDto),
    credits: tAccount.credits.map(toTAccountSideLineDto),
    debitTotal: toMoneyString(tAccount.debitTotal),
    creditTotal: toMoneyString(tAccount.creditTotal),
    balancingSide: tAccount.balancingSide,
    balancingAmount: toMoneyString(tAccount.balancingAmount),
    closingSide: tAccount.closingSide,
    closingAmount: toMoneyString(tAccount.closingAmount),
    verdict: tAccount.verdict,
  };
}

export function toAccountLedgerDto(report: AccountLedgerReport): AccountLedgerDto {
  return {
    header: toLedgerHeaderDto(report.header),
    accountId: report.accountId,
    accountCode: report.accountCode,
    accountName: report.accountName,
    accountType: report.accountType,
    normalBalance: report.normalBalance,
    periodStart: toIsoString(report.periodStart),
    periodEnd: toIsoString(report.periodEnd),
    openingBalance: toMoneyString(report.openingBalance),
    lines: report.lines.map(toLedgerLineDto),
    totalDebits: toMoneyString(report.totalDebits),
    totalCredits: toMoneyString(report.totalCredits),
    netMovement: toMoneyString(report.netMovement),
    closingBalance: toMoneyString(report.closingBalance),
    reconciliation: toReconciliationDto(report.reconciliation),
    tAccount: toTAccountDto(report.tAccount),
  };
}

function toGeneralLedgerAccountDto(account: GeneralLedgerAccount): GeneralLedgerAccountDto {
  return {
    accountId: account.accountId,
    accountCode: account.accountCode,
    accountName: account.accountName,
    accountType: account.accountType,
    normalBalance: account.normalBalance,
    openingBalance: toMoneyString(account.openingBalance),
    lines: account.lines.map(toLedgerLineDto),
    totalDebits: toMoneyString(account.totalDebits),
    totalCredits: toMoneyString(account.totalCredits),
    netMovement: toMoneyString(account.netMovement),
    closingBalance: toMoneyString(account.closingBalance),
    reconciles: account.reconciles,
  };
}

export function toGeneralLedgerDto(report: GeneralLedgerReport): GeneralLedgerDto {
  return {
    header: toLedgerHeaderDto(report.header),
    periodStart: toIsoString(report.periodStart),
    periodEnd: toIsoString(report.periodEnd),
    accounts: report.accounts.map(toGeneralLedgerAccountDto),
    totalDebits: toMoneyString(report.totalDebits),
    totalCredits: toMoneyString(report.totalCredits),
    crossFootDifference: toMoneyString(report.crossFootDifference),
    crossFootAgrees: report.crossFootAgrees,
    crossFootVerdict: report.crossFootVerdict,
    accountsWithActivity: report.accountsWithActivity,
    allAccountsReconcile: report.allAccountsReconcile,
  };
}

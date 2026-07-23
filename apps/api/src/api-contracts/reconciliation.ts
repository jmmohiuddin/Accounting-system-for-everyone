import type {
  ReconciliationMatch,
  ReconciliationReport,
  StatementImport,
  StatementLine,
} from '@prisma/client';
import type {
  ImportStatementResultDto,
  ReconciliationMatchDto,
  ReconciliationReportDto,
  ReconciliationWorkspaceDto,
  StatementImportDto,
  StatementLineDto,
} from '@nfos/shared';
import { toIsoString, toMoneyString } from './common.js';
import type {
  ImportStatementResult,
  ReconciliationWorkspace,
} from '../services/reconciliation-service/types.js';

export function toStatementImportDto(statementImport: StatementImport): StatementImportDto {
  return {
    id: statementImport.id,
    moneyAccountId: statementImport.moneyAccountId,
    periodStart: toIsoString(statementImport.periodStart),
    periodEnd: toIsoString(statementImport.periodEnd),
    openingBalance: toMoneyString(statementImport.openingBalance),
    closingBalance: toMoneyString(statementImport.closingBalance),
    fileName: statementImport.fileName,
    status: statementImport.status,
    completedAt: statementImport.completedAt ? toIsoString(statementImport.completedAt) : null,
    importedByFounderId: statementImport.importedByFounderId,
    createdAt: toIsoString(statementImport.createdAt),
  };
}

export function toStatementLineDto(line: StatementLine): StatementLineDto {
  return {
    id: line.id,
    statementImportId: line.statementImportId,
    date: toIsoString(line.date),
    amount: toMoneyString(line.amount),
    description: line.description,
    externalReference: line.externalReference,
  };
}

export function toReconciliationMatchDto(match: ReconciliationMatch): ReconciliationMatchDto {
  return {
    id: match.id,
    moneyAccountId: match.moneyAccountId,
    statementLineId: match.statementLineId,
    journalLineId: match.journalLineId,
    matchType: match.matchType,
    resolution: match.resolution,
    resultingJournalEntryId: match.resultingJournalEntryId,
    notes: match.notes,
    resolvedByFounderId: match.resolvedByFounderId,
    resolvedAt: match.resolvedAt ? toIsoString(match.resolvedAt) : null,
    createdAt: toIsoString(match.createdAt),
  };
}

export function toReconciliationWorkspaceDto(
  workspace: ReconciliationWorkspace,
): ReconciliationWorkspaceDto {
  return {
    statementImport: toStatementImportDto(workspace.statementImport),
    statementLines: workspace.statementLines.map(toStatementLineDto),
    matches: workspace.matches.map(toReconciliationMatchDto),
  };
}

export function toReconciliationReportDto(report: ReconciliationReport): ReconciliationReportDto {
  return {
    id: report.id,
    statementImportId: report.statementImportId,
    openingBalance: toMoneyString(report.openingBalance),
    closingBalance: toMoneyString(report.closingBalance),
    confirmedTotal: toMoneyString(report.confirmedTotal),
    outstandingTotal: toMoneyString(report.outstandingTotal),
    adjustedBookBalance: toMoneyString(report.adjustedBookBalance),
    difference: toMoneyString(report.difference),
    unknownCount: report.unknownCount,
    duplicateCount: report.duplicateCount,
    anomalyCount: report.anomalyCount,
    correctionCount: report.correctionCount,
    generatedByFounderId: report.generatedByFounderId,
    createdAt: toIsoString(report.createdAt),
  };
}

export function toImportStatementResultDto(
  result: ImportStatementResult,
): ImportStatementResultDto {
  return {
    statementImport: toStatementImportDto(result.statementImport),
    lineCount: result.lineCount,
    matched: result.matched,
    ambiguous: result.ambiguous,
    duplicateCandidate: result.duplicateCandidate,
    statementAnomaly: result.statementAnomaly,
    wrongAmount: result.wrongAmount,
    wrongDate: result.wrongDate,
    unknown: result.unknown,
    outstanding: result.outstanding,
  };
}

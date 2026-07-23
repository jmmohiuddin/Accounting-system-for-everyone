import type { IsoDateString, MoneyString } from '../common.js';
import type {
  ReconciliationMatchType,
  ReconciliationResolution,
  ReconciliationStatus,
} from '../enums.js';

/** Bank Reconciliation Engine (Architecture §12, founder decisions
 * 2026-07-21). Every DTO here is read-only reconciliation STATE — none of
 * it is the ledger itself; `resultingJournalEntryId` on
 * `ReconciliationMatchDto` is a cross-reference only. */

export interface StatementImportDto {
  id: string;
  moneyAccountId: string;
  periodStart: IsoDateString;
  periodEnd: IsoDateString;
  openingBalance: MoneyString;
  closingBalance: MoneyString;
  fileName: string;
  status: ReconciliationStatus;
  completedAt: IsoDateString | null;
  importedByFounderId: string;
  createdAt: IsoDateString;
}

export interface StatementLineDto {
  id: string;
  statementImportId: string;
  date: IsoDateString;
  amount: MoneyString;
  description: string;
  externalReference: string | null;
}

export interface ReconciliationMatchDto {
  id: string;
  moneyAccountId: string;
  statementLineId: string | null;
  journalLineId: string | null;
  matchType: ReconciliationMatchType;
  resolution: ReconciliationResolution;
  resultingJournalEntryId: string | null;
  notes: string | null;
  resolvedByFounderId: string | null;
  resolvedAt: IsoDateString | null;
  createdAt: IsoDateString;
}

export interface ReconciliationWorkspaceDto {
  statementImport: StatementImportDto;
  statementLines: StatementLineDto[];
  matches: ReconciliationMatchDto[];
}

export interface ReconciliationReportDto {
  id: string;
  statementImportId: string;
  openingBalance: MoneyString;
  closingBalance: MoneyString;
  confirmedTotal: MoneyString;
  outstandingTotal: MoneyString;
  adjustedBookBalance: MoneyString;
  difference: MoneyString;
  unknownCount: number;
  duplicateCount: number;
  anomalyCount: number;
  correctionCount: number;
  generatedByFounderId: string;
  createdAt: IsoDateString;
}

export interface ImportStatementResultDto {
  statementImport: StatementImportDto;
  lineCount: number;
  matched: number;
  ambiguous: number;
  duplicateCandidate: number;
  statementAnomaly: number;
  wrongAmount: number;
  wrongDate: number;
  unknown: number;
  outstanding: number;
}

/** Founder-supplied column mapping for one CSV upload (Architecture
 * §12.4) — not persisted as a reusable per-bank profile in V1, supplied
 * fresh at import time. */
export interface StatementColumnMappingDto {
  dateColumn: string;
  amountColumn?: string;
  debitColumn?: string;
  creditColumn?: string;
  descriptionColumn: string;
  referenceColumn?: string;
}

export type UnknownClassificationDto =
  | { transactionType: 'EXPENSE'; categoryAccountCode: string; description: string }
  | { transactionType: 'INCOME'; categoryAccountCode: string; description: string }
  | { transactionType: 'CAPITAL_CONTRIBUTION'; founderId: string }
  | { transactionType: 'CAPITAL_RETURN'; founderId: string }
  | { transactionType: 'PROFIT_WITHDRAWAL'; founderId: string }
  | { transactionType: 'TRANSFER'; otherMoneyAccountId: string; description: string };

import type {
  ReconciliationMatch,
  ReconciliationReport,
  StatementImport,
  StatementLine,
} from '@prisma/client';
import type { Prisma } from '@prisma/client';
import type { StatementColumnMapping } from '../../lib/statement-parser.js';

export interface ImportStatementInput {
  moneyAccountId: string;
  periodStart: Date;
  periodEnd: Date;
  openingBalance: Prisma.Decimal | string | number;
  closingBalance: Prisma.Decimal | string | number;
  fileName: string;
  csvContent: string;
  columnMapping: StatementColumnMapping;
  importedByFounderId: string;
}

export interface ImportStatementResult {
  statementImport: StatementImport;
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

export type UnknownClassification =
  | { transactionType: 'EXPENSE'; categoryAccountCode: string; description: string }
  | { transactionType: 'INCOME'; categoryAccountCode: string; description: string }
  | { transactionType: 'CAPITAL_CONTRIBUTION'; founderId: string }
  | { transactionType: 'CAPITAL_RETURN'; founderId: string }
  | { transactionType: 'PROFIT_WITHDRAWAL'; founderId: string }
  | { transactionType: 'TRANSFER'; otherMoneyAccountId: string; description: string };

export interface ReconciliationWorkspace {
  statementImport: StatementImport;
  statementLines: StatementLine[];
  matches: ReconciliationMatch[];
}

/**
 * Orchestrates the Bank Reconciliation workflow (Architecture §12,
 * founder decisions 2026-07-21). Owns no ledger-writing logic of its own
 * — every correction/classification/reversal it performs is a call into
 * the existing, unchanged Journal Posting Service / Transaction Engine,
 * exactly as a founder's own manual Journal Workspace entry would. This
 * service's own tables (`statement_imports`, `statement_lines`,
 * `reconciliation_matches`, `reconciliation_reports`) are the ONLY
 * things it ever writes directly.
 */
export interface ReconciliationService {
  importStatement(input: ImportStatementInput): Promise<ImportStatementResult>;
  getWorkspace(statementImportId: string): Promise<ReconciliationWorkspace>;
  /** Every statement import for one Money Account, newest period first —
   * the Reconciliation Status surface's read. */
  listForMoneyAccount(moneyAccountId: string): Promise<StatementImport[]>;

  /** AMBIGUOUS: the founder picked one candidate as the real match; every
   * sibling row (same statement line) becomes IGNORED. */
  confirmAmbiguousMatch(matchId: string, founderId: string): Promise<ReconciliationMatch>;
  /** DUPLICATE_CANDIDATE: the founder identified THIS row's journal line
   * as the erroneous duplicate — it is reversed, and its sibling row
   * (the real one) is confirmed. Never automatic (founder decision
   * 2026-07-21). */
  resolveDuplicate(matchId: string, founderId: string): Promise<ReconciliationMatch>;
  /** STATEMENT_ANOMALY: manual investigation only — records findings,
   * never posts anything (founder decision 2026-07-21). Resolves every
   * sibling row sharing the same journal line together. */
  investigateAnomaly(
    matchId: string,
    founderId: string,
    notes: string,
  ): Promise<ReconciliationMatch[]>;
  /** WRONG_AMOUNT / WRONG_DATE: reverses the original entry and posts a
   * corrected replacement (founder decision 2026-07-21 — same mechanism
   * for both). */
  acceptCorrection(matchId: string, founderId: string): Promise<ReconciliationMatch>;
  /** UNKNOWN: founder classifies it as a real transaction type, dated to
   * when the money actually moved (the statement line's own date). */
  classifyUnknown(
    matchId: string,
    founderId: string,
    classification: UnknownClassification,
  ): Promise<ReconciliationMatch>;

  /** Hard stop unless every match row is resolved AND the balance check
   * is exactly zero (§12.2 "Balance mismatch"). Generates and returns the
   * Reconciliation Report. */
  completeReconciliation(
    statementImportId: string,
    founderId: string,
  ): Promise<ReconciliationReport>;
  /** The most recently generated report for this import (render/export/
   * print — Documents Vault storage is deferred, founder decision
   * 2026-07-21). Null if reconciliation was never completed. */
  getLatestReport(statementImportId: string): Promise<ReconciliationReport | null>;
  /** Reopen policy (founder decision 2026-07-21, valid until Fiscal
   * Period Locking exists): always allowed for a COMPLETED import. */
  reopenReconciliation(statementImportId: string, founderId: string): Promise<StatementImport>;
}

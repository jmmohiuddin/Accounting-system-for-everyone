import type {
  ReconciliationMatch,
  ReconciliationMatchType,
  ReconciliationResolution,
} from '@prisma/client';

export interface ReconciliationMatchCreateData {
  id: string;
  moneyAccountId: string;
  statementLineId?: string | null;
  journalLineId?: string | null;
  matchType: ReconciliationMatchType;
  resolution?: ReconciliationResolution;
}

export interface ReconciliationMatchUpdateData {
  resolution?: ReconciliationResolution;
  /** Set on an UNKNOWN row once classified — links it to the journal
   * line the new entry produced on the reconciled Money Account, closing
   * the Trace loop. Never set on any other row (every other type already
   * had its journalLineId at creation time). */
  journalLineId?: string | null;
  resultingJournalEntryId?: string | null;
  notes?: string | null;
  resolvedByFounderId?: string | null;
  resolvedAt?: Date | null;
}

export interface ReconciliationMatchFilters {
  matchType?: ReconciliationMatchType;
  resolution?: ReconciliationResolution;
}

/**
 * Persistence for reconciliation match/candidate rows (Architecture §12.2).
 * No matching RULE lives here — Reconciliation Matching Service owns
 * deciding what type/resolution a row gets; this repository only
 * stores/retrieves exactly as told.
 */
export interface ReconciliationMatchRepository {
  create(data: ReconciliationMatchCreateData): Promise<ReconciliationMatch>;
  createMany(rows: ReconciliationMatchCreateData[]): Promise<number>;
  update(id: string, data: ReconciliationMatchUpdateData): Promise<ReconciliationMatch>;
  findById(id: string): Promise<ReconciliationMatch | null>;
  findByStatementLine(statementLineId: string): Promise<ReconciliationMatch[]>;
  findByJournalLine(journalLineId: string): Promise<ReconciliationMatch[]>;
  /** Every match row belonging to one statement import, across its
   * statement lines — the matching workspace's primary read. */
  findByStatementImport(
    statementImportId: string,
    filters?: ReconciliationMatchFilters,
  ): Promise<ReconciliationMatch[]>;
  findByMoneyAccount(
    moneyAccountId: string,
    filters?: ReconciliationMatchFilters,
  ): Promise<ReconciliationMatch[]>;
}

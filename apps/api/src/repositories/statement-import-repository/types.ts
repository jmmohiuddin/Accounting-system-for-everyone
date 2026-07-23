import type { Prisma, StatementImport } from '@prisma/client';

export interface StatementImportCreateData {
  id: string;
  moneyAccountId: string;
  periodStart: Date;
  periodEnd: Date;
  openingBalance: Prisma.Decimal | string | number;
  closingBalance: Prisma.Decimal | string | number;
  fileName: string;
  contentHash: string;
  importedByFounderId: string;
}

/**
 * Persistence for one uploaded bank/wallet statement (Architecture §12.4).
 * No parsing, matching, or completion RULE lives here — this repository
 * only stores/retrieves rows exactly as told, same division of
 * responsibility as every other repository in this layer.
 */
export interface StatementImportRepository {
  create(data: StatementImportCreateData): Promise<StatementImport>;
  findById(id: string): Promise<StatementImport | null>;
  /** The idempotency safeguard's read side (founder decision 2026-07-21)
   * — a non-null result means this exact file was already imported for
   * this Money Account. */
  findByContentHash(moneyAccountId: string, contentHash: string): Promise<StatementImport | null>;
  findByMoneyAccount(moneyAccountId: string): Promise<StatementImport[]>;
  markCompleted(id: string, completedAt: Date): Promise<StatementImport>;
  /** Reopen policy (founder decision 2026-07-21, valid until Fiscal
   * Period Locking exists): clears `completedAt` and returns the import
   * to IN_PROGRESS. The caller is responsible for the Audit Trail entry —
   * this method only performs the state change. */
  reopen(id: string): Promise<StatementImport>;
}

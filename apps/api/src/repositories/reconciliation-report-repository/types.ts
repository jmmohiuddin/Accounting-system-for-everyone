import type { Prisma, ReconciliationReport } from '@prisma/client';

export interface ReconciliationReportCreateData {
  id: string;
  statementImportId: string;
  openingBalance: Prisma.Decimal | string | number;
  closingBalance: Prisma.Decimal | string | number;
  confirmedTotal: Prisma.Decimal | string | number;
  outstandingTotal: Prisma.Decimal | string | number;
  adjustedBookBalance: Prisma.Decimal | string | number;
  difference: Prisma.Decimal | string | number;
  unknownCount: number;
  duplicateCount: number;
  anomalyCount: number;
  correctionCount: number;
  generatedByFounderId: string;
}

/** Persistence for generated Reconciliation Reports (Architecture §12.3)
 * — render/export/print snapshots, never overwritten (a reopen-then-
 * recomplete cycle creates a new row). */
export interface ReconciliationReportRepository {
  create(data: ReconciliationReportCreateData): Promise<ReconciliationReport>;
  findLatestByImport(statementImportId: string): Promise<ReconciliationReport | null>;
  findById(id: string): Promise<ReconciliationReport | null>;
}

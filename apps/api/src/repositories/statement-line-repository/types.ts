import type { Prisma, StatementLine } from '@prisma/client';

export interface StatementLineCreateData {
  id: string;
  statementImportId: string;
  date: Date;
  amount: Prisma.Decimal | string | number;
  description: string;
  externalReference?: string | null;
}

export interface StatementLineRepository {
  createMany(lines: StatementLineCreateData[]): Promise<number>;
  findByImport(statementImportId: string): Promise<StatementLine[]>;
  findById(id: string): Promise<StatementLine | null>;
}

import { Prisma, type PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { PrismaJournalRepository } from '../journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../journal-line-repository/journal-line.repository.js';
import { PrismaOfficeExpenseRepository } from '../office-expense-repository/office-expense.repository.js';
import type { OfficeExpenseUnitOfWork, OfficeExpenseWriteContext } from './types.js';

export class PrismaOfficeExpenseUnitOfWork implements OfficeExpenseUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: OfficeExpenseWriteContext) => Promise<T>): Promise<T> {
    return this.db.$transaction(
      async (tx) =>
        fn({
          journalRepository: new PrismaJournalRepository(tx),
          journalLineRepository: new PrismaJournalLineRepository(tx),
          officeExpenseRepository: new PrismaOfficeExpenseRepository(tx),
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}

export const officeExpenseUnitOfWork = new PrismaOfficeExpenseUnitOfWork();

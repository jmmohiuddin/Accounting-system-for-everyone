import { Prisma, type PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { PrismaJournalRepository } from '../journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../journal-line-repository/journal-line.repository.js';
import { PrismaReconciliationMatchRepository } from '../reconciliation-match-repository/reconciliation-match.repository.js';
import type { ReconciliationUnitOfWork, ReconciliationWriteContext } from './types.js';

export class PrismaReconciliationUnitOfWork implements ReconciliationUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: ReconciliationWriteContext) => Promise<T>): Promise<T> {
    return this.db.$transaction(
      async (tx) =>
        fn({
          journalRepository: new PrismaJournalRepository(tx),
          journalLineRepository: new PrismaJournalLineRepository(tx),
          reconciliationMatchRepository: new PrismaReconciliationMatchRepository(tx),
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}

export const reconciliationUnitOfWork = new PrismaReconciliationUnitOfWork();

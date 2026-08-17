import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { runSerializableWrite } from '../shared/serializable-write.js';
import { PrismaJournalRepository } from '../journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../journal-line-repository/journal-line.repository.js';
import type { JournalUnitOfWork, JournalWriteContext } from './types.js';

export class PrismaJournalUnitOfWork implements JournalUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: JournalWriteContext) => Promise<T>): Promise<T> {
    return runSerializableWrite(
      this.db,
      (tx) => ({
        journalRepository: new PrismaJournalRepository(tx),
        journalLineRepository: new PrismaJournalLineRepository(tx),
      }),
      fn,
    );
  }
}

export const journalUnitOfWork = new PrismaJournalUnitOfWork();

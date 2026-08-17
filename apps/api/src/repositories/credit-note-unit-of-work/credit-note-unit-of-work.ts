import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { runSerializableWrite } from '../shared/serializable-write.js';
import { PrismaCreditNoteRepository } from '../credit-note-repository/credit-note.repository.js';
import { PrismaJournalRepository } from '../journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../journal-line-repository/journal-line.repository.js';
import type { CreditNoteUnitOfWork, CreditNoteWriteContext } from './types.js';

export class PrismaCreditNoteUnitOfWork implements CreditNoteUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: CreditNoteWriteContext) => Promise<T>): Promise<T> {
    return runSerializableWrite(
      this.db,
      (tx) => ({
        journalRepository: new PrismaJournalRepository(tx),
        journalLineRepository: new PrismaJournalLineRepository(tx),
        creditNoteRepository: new PrismaCreditNoteRepository(tx),
      }),
      fn,
    );
  }
}

export const creditNoteUnitOfWork = new PrismaCreditNoteUnitOfWork();

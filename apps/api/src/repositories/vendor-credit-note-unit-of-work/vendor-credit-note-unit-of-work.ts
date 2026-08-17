import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { runSerializableWrite } from '../shared/serializable-write.js';
import { PrismaJournalRepository } from '../journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../journal-line-repository/journal-line.repository.js';
import { PrismaVendorCreditNoteRepository } from '../vendor-credit-note-repository/vendor-credit-note.repository.js';
import type { VendorCreditNoteUnitOfWork, VendorCreditNoteWriteContext } from './types.js';

export class PrismaVendorCreditNoteUnitOfWork implements VendorCreditNoteUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: VendorCreditNoteWriteContext) => Promise<T>): Promise<T> {
    return runSerializableWrite(
      this.db,
      (tx) => ({
        journalRepository: new PrismaJournalRepository(tx),
        journalLineRepository: new PrismaJournalLineRepository(tx),
        vendorCreditNoteRepository: new PrismaVendorCreditNoteRepository(tx),
      }),
      fn,
    );
  }
}

export const vendorCreditNoteUnitOfWork = new PrismaVendorCreditNoteUnitOfWork();

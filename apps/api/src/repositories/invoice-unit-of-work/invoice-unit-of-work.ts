import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { runSerializableWrite } from '../shared/serializable-write.js';
import { PrismaInvoiceRepository } from '../invoice-repository/invoice.repository.js';
import { PrismaJournalRepository } from '../journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../journal-line-repository/journal-line.repository.js';
import type { InvoiceUnitOfWork, InvoiceWriteContext } from './types.js';

export class PrismaInvoiceUnitOfWork implements InvoiceUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: InvoiceWriteContext) => Promise<T>): Promise<T> {
    return runSerializableWrite(
      this.db,
      (tx) => ({
        journalRepository: new PrismaJournalRepository(tx),
        journalLineRepository: new PrismaJournalLineRepository(tx),
        invoiceRepository: new PrismaInvoiceRepository(tx),
      }),
      fn,
    );
  }
}

export const invoiceUnitOfWork = new PrismaInvoiceUnitOfWork();

import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { runSerializableWrite } from '../shared/serializable-write.js';
import { PrismaJournalRepository } from '../journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../journal-line-repository/journal-line.repository.js';
import { PrismaReceiptRepository } from '../receipt-repository/receipt.repository.js';
import { PrismaReceiptAllocationRepository } from '../receipt-allocation-repository/receipt-allocation.repository.js';
import type { ReceiptUnitOfWork, ReceiptWriteContext } from './types.js';

export class PrismaReceiptUnitOfWork implements ReceiptUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: ReceiptWriteContext) => Promise<T>): Promise<T> {
    return runSerializableWrite(
      this.db,
      (tx) => ({
        journalRepository: new PrismaJournalRepository(tx),
        journalLineRepository: new PrismaJournalLineRepository(tx),
        receiptRepository: new PrismaReceiptRepository(tx),
        receiptAllocationRepository: new PrismaReceiptAllocationRepository(tx),
      }),
      fn,
    );
  }
}

export const receiptUnitOfWork = new PrismaReceiptUnitOfWork();

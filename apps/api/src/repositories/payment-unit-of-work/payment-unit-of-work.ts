import { Prisma, type PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { PrismaJournalRepository } from '../journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../journal-line-repository/journal-line.repository.js';
import { PrismaPaymentRepository } from '../payment-repository/payment.repository.js';
import type { PaymentUnitOfWork, PaymentWriteContext } from './types.js';

export class PrismaPaymentUnitOfWork implements PaymentUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: PaymentWriteContext) => Promise<T>): Promise<T> {
    return this.db.$transaction(
      async (tx) =>
        fn({
          journalRepository: new PrismaJournalRepository(tx),
          journalLineRepository: new PrismaJournalLineRepository(tx),
          paymentRepository: new PrismaPaymentRepository(tx),
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}

export const paymentUnitOfWork = new PrismaPaymentUnitOfWork();

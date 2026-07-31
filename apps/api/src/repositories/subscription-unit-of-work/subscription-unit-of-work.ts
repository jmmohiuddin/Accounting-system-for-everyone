import { Prisma, type PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { PrismaJournalRepository } from '../journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../journal-line-repository/journal-line.repository.js';
import { PrismaRecurringItemRepository } from '../recurring-item-repository/recurring-item.repository.js';
import { PrismaRecurringItemRenewalRepository } from '../recurring-item-renewal-repository/recurring-item-renewal.repository.js';
import type { SubscriptionUnitOfWork, SubscriptionWriteContext } from './types.js';

export class PrismaSubscriptionUnitOfWork implements SubscriptionUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: SubscriptionWriteContext) => Promise<T>): Promise<T> {
    return this.db.$transaction(
      async (tx) =>
        fn({
          journalRepository: new PrismaJournalRepository(tx),
          journalLineRepository: new PrismaJournalLineRepository(tx),
          recurringItemRepository: new PrismaRecurringItemRepository(tx),
          recurringItemRenewalRepository: new PrismaRecurringItemRenewalRepository(tx),
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}

export const subscriptionUnitOfWork = new PrismaSubscriptionUnitOfWork();

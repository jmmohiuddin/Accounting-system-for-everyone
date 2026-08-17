import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { runSerializableWrite } from '../shared/serializable-write.js';
import { PrismaJournalRepository } from '../journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../journal-line-repository/journal-line.repository.js';
import { PrismaPrepaidItemRepository } from '../prepaid-item-repository/prepaid-item.repository.js';
import { PrismaDeferredRevenueItemRepository } from '../deferred-revenue-repository/deferred-revenue.repository.js';
import { PrismaAdjustmentScheduleRepository } from '../adjustment-schedule-repository/adjustment-schedule.repository.js';
import type { AdjustmentUnitOfWork, AdjustmentWriteContext } from './types.js';

export class PrismaAdjustmentUnitOfWork implements AdjustmentUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: AdjustmentWriteContext) => Promise<T>): Promise<T> {
    return runSerializableWrite(
      this.db,
      (tx) => ({
        journalRepository: new PrismaJournalRepository(tx),
        journalLineRepository: new PrismaJournalLineRepository(tx),
        prepaidItemRepository: new PrismaPrepaidItemRepository(tx),
        deferredRevenueItemRepository: new PrismaDeferredRevenueItemRepository(tx),
        adjustmentScheduleRepository: new PrismaAdjustmentScheduleRepository(tx),
      }),
      fn,
    );
  }
}

export const adjustmentUnitOfWork = new PrismaAdjustmentUnitOfWork();

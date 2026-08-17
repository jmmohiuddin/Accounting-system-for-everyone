import type { AdjustmentItemType, AdjustmentSchedule } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  AdjustmentScheduleListFilter,
  AdjustmentScheduleRepository,
  CreateAdjustmentScheduleData,
  MarkAdjustmentPostedData,
} from './types.js';

export class PrismaAdjustmentScheduleRepository implements AdjustmentScheduleRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async createMany(rows: CreateAdjustmentScheduleData[]): Promise<AdjustmentSchedule[]> {
    // Sequential .create() calls rather than createMany(), for the reason
    // JournalPostingService.postWithinTransaction spells out at length:
    // createMany() does not return the created rows, and re-reading them
    // would need an ORDER BY over timestamps that can collide inside one
    // batch. Here the order IS the meaning -- period 1 through period N,
    // with the rounding residual in the last one -- so the version that is
    // trivially, obviously correct wins over the one round-trip saved.
    const created: AdjustmentSchedule[] = [];
    for (const row of rows) {
      created.push(
        await this.db.adjustmentSchedule.create({
          data: {
            id: row.id,
            itemType: row.itemType,
            itemId: row.itemId,
            periodNumber: row.periodNumber,
            periodStart: row.periodStart,
            periodEnd: row.periodEnd,
            amount: row.amount,
          },
        }),
      );
    }
    return created;
  }

  async findById(id: string): Promise<AdjustmentSchedule | null> {
    return this.db.adjustmentSchedule.findUnique({ where: { id } });
  }

  async findMany(filter: AdjustmentScheduleListFilter = {}): Promise<AdjustmentSchedule[]> {
    const dueWindow =
      filter.dueOnOrAfter || filter.dueOnOrBefore
        ? {
            periodEnd: {
              ...(filter.dueOnOrAfter ? { gte: filter.dueOnOrAfter } : {}),
              ...(filter.dueOnOrBefore ? { lte: filter.dueOnOrBefore } : {}),
            },
          }
        : {};

    return this.db.adjustmentSchedule.findMany({
      where: {
        ...(filter.itemType ? { itemType: filter.itemType } : {}),
        ...(filter.itemId ? { itemId: filter.itemId } : {}),
        ...(filter.status ? { status: filter.status } : {}),
        ...dueWindow,
      },
      orderBy: [{ periodEnd: 'asc' }, { itemId: 'asc' }, { periodNumber: 'asc' }],
    });
  }

  async findByItem(itemType: AdjustmentItemType, itemId: string): Promise<AdjustmentSchedule[]> {
    return this.db.adjustmentSchedule.findMany({
      where: { itemType, itemId },
      orderBy: { periodNumber: 'asc' },
    });
  }

  async markPosted(id: string, data: MarkAdjustmentPostedData): Promise<AdjustmentSchedule | null> {
    // updateMany, not update: the WHERE clause carries the idempotency
    // guard (TR-JOB-01). `update` matches on the primary key alone and
    // would happily relink an already-posted row to a second entry; this
    // matches only a row that has never posted, so a duplicate call
    // affects zero rows and returns null for the caller to recognize.
    const result = await this.db.adjustmentSchedule.updateMany({
      where: { id, journalEntryId: null, status: 'SCHEDULED' },
      data: { journalEntryId: data.journalEntryId, postedAt: data.postedAt, status: 'POSTED' },
    });
    if (result.count === 0) return null;
    return this.db.adjustmentSchedule.findUniqueOrThrow({ where: { id } });
  }

  async markSkipped(id: string): Promise<AdjustmentSchedule | null> {
    // Same guard shape as markPosted: a row that has already produced a
    // journal entry can never be retro-cancelled -- the entry is real and
    // immutable (BR-02), so the plan must keep saying so.
    const result = await this.db.adjustmentSchedule.updateMany({
      where: { id, journalEntryId: null, status: 'SCHEDULED' },
      data: { status: 'SKIPPED' },
    });
    if (result.count === 0) return null;
    return this.db.adjustmentSchedule.findUniqueOrThrow({ where: { id } });
  }
}

export const adjustmentScheduleRepository = new PrismaAdjustmentScheduleRepository();

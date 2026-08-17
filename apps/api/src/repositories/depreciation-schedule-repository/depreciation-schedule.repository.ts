import type { DepreciationSchedule } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  CreateDepreciationScheduleData,
  DepreciationScheduleRepository,
  DuePeriodFilter,
  MarkPostedData,
} from './types.js';

export class PrismaDepreciationScheduleRepository implements DepreciationScheduleRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  /** One statement, not sixty — same reasoning as
   * `PrismaLoanScheduleRepository.createMany`: a schedule row carries its
   * own `periodNumber`, so reading it back in order is exact no matter
   * what order the insert used, and a 240-month patent is 240 rows. */
  async createMany(rows: CreateDepreciationScheduleData[]): Promise<void> {
    if (rows.length === 0) return;
    await this.db.depreciationSchedule.createMany({ data: rows });
  }

  async findByAssetId(assetId: string): Promise<DepreciationSchedule[]> {
    return this.db.depreciationSchedule.findMany({
      where: { assetId },
      orderBy: { periodNumber: 'asc' },
    });
  }

  async findById(id: string): Promise<DepreciationSchedule | null> {
    return this.db.depreciationSchedule.findUnique({ where: { id } });
  }

  async findDuePeriods(filter: DuePeriodFilter): Promise<DepreciationSchedule[]> {
    return this.db.depreciationSchedule.findMany({
      where: this.dueWhere(filter),
      // Oldest period first, across assets. A backlog must post in
      // chronological order or an asset's ledger reads as though March
      // were depreciated after April — and `periodNumber` breaks the tie
      // between two rows that end on the same day, which every asset's
      // rows do once more than one asset exists.
      orderBy: [{ periodEnd: 'asc' }, { periodNumber: 'asc' }, { assetId: 'asc' }],
      ...(filter.limit === undefined ? {} : { take: filter.limit }),
    });
  }

  async countDuePeriods(filter: Omit<DuePeriodFilter, 'limit'>): Promise<number> {
    return this.db.depreciationSchedule.count({ where: this.dueWhere(filter) });
  }

  async markPosted(id: string, data: MarkPostedData): Promise<boolean> {
    // updateMany, not update: `update` matches on the primary key alone and
    // would happily overwrite an already-linked row. The extra
    // `status: 'SCHEDULED', journalEntryId: null` in the WHERE is what makes
    // "check it hasn't posted" and "record that it has" ONE atomic
    // statement — layer 2 of TR-JOB-01's three (see types.ts).
    const result = await this.db.depreciationSchedule.updateMany({
      where: { id, status: 'SCHEDULED', journalEntryId: null },
      data: {
        journalEntryId: data.journalEntryId,
        postedAt: data.postedAt,
        status: 'POSTED',
      },
    });
    return result.count === 1;
  }

  async markSkipped(id: string): Promise<boolean> {
    const result = await this.db.depreciationSchedule.updateMany({
      where: { id, status: 'SCHEDULED', journalEntryId: null },
      data: { status: 'SKIPPED' },
    });
    return result.count === 1;
  }

  async deleteUnpostedFrom(assetId: string, fromPeriodNumber: number): Promise<number> {
    // `status: { not: 'POSTED' }` is belt to `journalEntryId: null`'s
    // braces, and both are kept: the CHECK constraint
    // `depreciation_schedules_posted_iff_entry` already makes them
    // equivalent, but this is the statement that would destroy the only
    // record of what a real journal entry was for if it were ever wrong,
    // so it does not rely on a constraint in another file to be safe.
    const result = await this.db.depreciationSchedule.deleteMany({
      where: {
        assetId,
        periodNumber: { gte: fromPeriodNumber },
        status: { not: 'POSTED' },
        journalEntryId: null,
      },
    });
    return result.count;
  }

  async highestPostedPeriodNumber(assetId: string): Promise<number> {
    const row = await this.db.depreciationSchedule.findFirst({
      where: { assetId, status: 'POSTED' },
      orderBy: { periodNumber: 'desc' },
      select: { periodNumber: true },
    });
    return row?.periodNumber ?? 0;
  }

  /** The one WHERE both `findDuePeriods` and `countDuePeriods` use, spelled
   * once so the list and its count can never disagree about what "due"
   * means — the exact drift that makes a job report "3 remaining" forever
   * while posting nothing. */
  private dueWhere(filter: Omit<DuePeriodFilter, 'limit'>) {
    return {
      status: 'SCHEDULED' as const,
      journalEntryId: null,
      periodEnd: { lte: filter.onOrBefore },
      ...(filter.assetId ? { assetId: filter.assetId } : {}),
    };
  }
}

export const depreciationScheduleRepository = new PrismaDepreciationScheduleRepository();

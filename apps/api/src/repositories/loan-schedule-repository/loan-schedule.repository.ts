import type { LoanSchedule } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { CreateLoanScheduleData, LoanScheduleRepository, MarkAccruedData } from './types.js';

export class PrismaLoanScheduleRepository implements LoanScheduleRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  /** `createMany` here, unlike the deliberate row-by-row loop in Journal
   * Posting Service: a journal entry's line ORDER is meaningful and
   * createMany does not return the rows, so ordering them again afterwards
   * would be ambiguous. A schedule row carries its own `periodNumber`, so
   * reading it back in order is exact no matter what order the insert
   * happened to use -- and a 60-month loan is 60 rows, which is a real
   * reason to send one statement instead of sixty. */
  async createMany(rows: CreateLoanScheduleData[]): Promise<void> {
    await this.db.loanSchedule.createMany({ data: rows });
  }

  async findByLoanId(loanId: string): Promise<LoanSchedule[]> {
    return this.db.loanSchedule.findMany({
      where: { loanId },
      orderBy: { periodNumber: 'asc' },
    });
  }

  async findEarliestUnaccrued(loanId: string, onOrBefore: Date): Promise<LoanSchedule | null> {
    return this.db.loanSchedule.findFirst({
      where: {
        loanId,
        status: 'SCHEDULED',
        journalEntryId: null,
        dueDate: { lte: onOrBefore },
      },
      orderBy: { periodNumber: 'asc' },
    });
  }

  async countUnaccrued(loanId: string, onOrBefore: Date): Promise<number> {
    return this.db.loanSchedule.count({
      where: {
        loanId,
        status: 'SCHEDULED',
        journalEntryId: null,
        dueDate: { lte: onOrBefore },
      },
    });
  }

  async markAccrued(id: string, data: MarkAccruedData): Promise<boolean> {
    // updateMany, not update: `update` matches on the primary key alone and
    // would happily overwrite an already-linked row. The extra
    // `journalEntryId: null` in the WHERE is what makes "check it hasn't
    // posted" and "record that it has" one atomic statement.
    const result = await this.db.loanSchedule.updateMany({
      where: { id, journalEntryId: null },
      data: {
        journalEntryId: data.journalEntryId,
        postedAt: data.postedAt,
        status: 'POSTED',
      },
    });
    return result.count === 1;
  }

  async markSkipped(id: string): Promise<boolean> {
    const result = await this.db.loanSchedule.updateMany({
      where: { id, journalEntryId: null },
      data: { status: 'SKIPPED' },
    });
    return result.count === 1;
  }
}

export const loanScheduleRepository = new PrismaLoanScheduleRepository();

import type { FiscalPeriod, FiscalPeriodType } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  FiscalPeriodCreateInput,
  FiscalPeriodRepository,
  FiscalPeriodStatusUpdate,
} from './types.js';

export class PrismaFiscalPeriodRepository implements FiscalPeriodRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async findAll(): Promise<FiscalPeriod[]> {
    return this.db.fiscalPeriod.findMany({ orderBy: { periodStart: 'asc' } });
  }

  async findById(id: string): Promise<FiscalPeriod | null> {
    return this.db.fiscalPeriod.findUnique({ where: { id } });
  }

  async findContaining(date: Date = new Date()): Promise<FiscalPeriod | null> {
    // MOST SPECIFIC WINS, and this ordering is not cosmetic. Periods are NOT
    // globally non-overlapping: the database forbids two periods of the SAME
    // granularity from overlapping (the three `fiscal_periods_no_overlap_*`
    // constraints), and deliberately permits a MONTH grid to sit inside the
    // seeded statutory YEAR — which is what a month-end close (FR-140, PRD
    // §17.6) needs. A September date is then contained by both.
    //
    // Trigger 10 -- the authority on which period a posting falls in --
    // resolves that with `ORDER BY (period_end - period_start) ASC,
    // period_start DESC LIMIT 1`, and this must resolve it identically, or
    // the service layer and the database would disagree about which period a
    // date belongs to, which is the worst possible place for a disagreement.
    //
    // The sort is finished in memory rather than in the query because the
    // primary key of the ordering is a SPAN, `period_end - period_start`, and
    // Prisma's `orderBy` can only name columns. The candidate set is every
    // period containing one date — at most one row per granularity, so at
    // most three — which makes the cost here indistinguishable from zero and
    // is why this is not worth dropping to raw SQL for.
    const containing = await this.db.fiscalPeriod.findMany({
      where: { periodStart: { lte: date }, periodEnd: { gte: date } },
    });
    return (
      containing
        .slice()
        .sort(
          (a, b) =>
            spanInDays(a) - spanInDays(b) || b.periodStart.getTime() - a.periodStart.getTime(),
        )
        .at(0) ?? null
    );
  }

  async findByFiscalYear(fiscalYear: number): Promise<FiscalPeriod[]> {
    return this.db.fiscalPeriod.findMany({
      where: { fiscalYear },
      orderBy: { periodStart: 'asc' },
    });
  }

  async findOverlapping(
    start: Date,
    end: Date,
    periodType: FiscalPeriodType,
  ): Promise<FiscalPeriod[]> {
    return this.db.fiscalPeriod.findMany({
      // Two inclusive ranges intersect exactly when each starts on or before
      // the other ends. Stated that way rather than as a list of containment
      // cases, because the four-case version is where an off-by-one hides.
      where: { periodType, periodStart: { lte: end }, periodEnd: { gte: start } },
      orderBy: { periodStart: 'asc' },
    });
  }

  async createMany(periods: FiscalPeriodCreateInput[]): Promise<FiscalPeriod[]> {
    // Sequential, not `Promise.all`. The rows of a grid are written in date
    // order so a rejection names the FIRST period that collides rather than
    // whichever of twelve concurrent inserts happened to reach the constraint
    // first — the difference between "September is already open" and "one of
    // these twelve is already open".
    const created: FiscalPeriod[] = [];
    for (const period of periods) {
      created.push(await this.db.fiscalPeriod.create({ data: period }));
    }
    return created;
  }

  async updateStatus(id: string, data: FiscalPeriodStatusUpdate): Promise<FiscalPeriod> {
    return this.db.fiscalPeriod.update({
      where: { id },
      // Every optional field is spread conditionally so that omitting it
      // leaves the stored value alone while an explicit `null` clears it --
      // the two cases a plain `lockedAt: data.lockedAt` could not tell apart,
      // and the distinction the reopen path depends on to clear `closedAt`
      // and `lockedAt` without touching anything it was not asked about.
      data: {
        status: data.status,
        ...(data.closedAt !== undefined ? { closedAt: data.closedAt } : {}),
        ...(data.closedByFounderId !== undefined
          ? { closedByFounderId: data.closedByFounderId }
          : {}),
        ...(data.lockedAt !== undefined ? { lockedAt: data.lockedAt } : {}),
        ...(data.lockedByFounderId !== undefined
          ? { lockedByFounderId: data.lockedByFounderId }
          : {}),
        ...(data.reopenedAt !== undefined ? { reopenedAt: data.reopenedAt } : {}),
        ...(data.reopenReason !== undefined ? { reopenReason: data.reopenReason } : {}),
      },
    });
  }
}

/** The period's length, as the same integer difference Trigger 10's
 * `period_end - period_start` produces in PostgreSQL. Both ends are `@db.Date`
 * columns read back as UTC midnight, so the division is exact — no daylight
 * saving offset can ever make it a fraction. */
function spanInDays(period: FiscalPeriod): number {
  return (period.periodEnd.getTime() - period.periodStart.getTime()) / 86_400_000;
}

export const fiscalPeriodRepository = new PrismaFiscalPeriodRepository();

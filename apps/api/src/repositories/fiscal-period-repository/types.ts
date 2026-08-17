import type { FiscalPeriod, FiscalPeriodStatus, FiscalPeriodType } from '@prisma/client';

/** The state transition Close Service drives a period through: OPEN →
 * CLOSING → CLOSED → LOCKED, and back to OPEN on a reopen (TR-CLO-02).
 *
 * Every timestamp moves WITH the status rather than in a separate call,
 * because a status and its timestamp disagreeing is a row nothing downstream
 * can judge — a status of LOCKED with a null `lockedAt` is a row the INV-14
 * verification check cannot judge at all, since it keys its "written after
 * the period was sealed" comparison on exactly that timestamp.
 *
 * Every optional field follows one rule: an explicit `null` CLEARS it,
 * omitting it leaves the stored value untouched. That distinction is what
 * lets a reopen clear `lockedAt` and `closedAt` while a lock sets them,
 * through a single method. */
export interface FiscalPeriodStatusUpdate {
  status: FiscalPeriodStatus;
  closedAt?: Date | null;
  closedByFounderId?: string | null;
  lockedAt?: Date | null;
  lockedByFounderId?: string | null;
  /** FR-144. Recorded on the row as well as in the chained
   * `close.periodReopened` event, so a period can say for itself that the
   * figures behind it have been reopened. */
  reopenedAt?: Date | null;
  reopenReason?: string | null;
}

/** One row of a generated grid. `fiscalYear` and `periodType` are required
 * here even though both are optional/defaulted in the schema, because a
 * period created through this repository is by definition part of a grid —
 * the grouping key and the granularity are what make it one. */
export interface FiscalPeriodCreateInput {
  id: string;
  periodStart: Date;
  periodEnd: Date;
  periodType: FiscalPeriodType;
  fiscalYear: number;
}

/**
 * Persistence for the Fiscal Period aggregate (Architecture BR-04, AR-06).
 * Contains no notion of which period an entry date "should" fall into, no
 * notion of when a status change is legal, and no notion of what a valid grid
 * looks like -- that validation belongs to Close Service
 * (application-level) and to Trigger 10 and the `fiscal_periods_no_overlap_*`
 * constraints (the authorities). This repository only reads and writes rows
 * exactly as told.
 */
export interface FiscalPeriodRepository {
  findAll(): Promise<FiscalPeriod[]>;
  findById(id: string): Promise<FiscalPeriod | null>;
  /**
   * The period whose [periodStart, periodEnd] range contains the given date
   * (defaults to now), resolving overlap the way Trigger 10 does.
   *
   * More than one row CAN match, and this interface used to claim otherwise.
   * Two periods of the same granularity never overlap — the database enforces
   * that — but a MONTH grid may sit inside the seeded statutory YEAR, so a
   * September date is contained by both. The SHORTEST containing period wins:
   * most specific, resolved identically in both places that decide which
   * period a posting falls in.
   */
  findContaining(date?: Date): Promise<FiscalPeriod | null>;
  /** Every period of one fiscal year, in date order — the grid, as generated.
   * Empty for a year that has never been opened, which is exactly the check
   * `openFiscalYear` makes before generating one. */
  findByFiscalYear(fiscalYear: number): Promise<FiscalPeriod[]>;
  /** Every period of the given granularity whose range intersects
   * [start, end], inclusive at both ends. Defence in depth (A3) in front of
   * the `fiscal_periods_no_overlap_*` constraints: the constraint is the
   * authority and rejects the write either way, but a service that reads
   * first can name WHICH period is in the way instead of surfacing a
   * constraint violation. */
  findOverlapping(start: Date, end: Date, periodType: FiscalPeriodType): Promise<FiscalPeriod[]>;
  /** Writes a whole grid in one call, in the order given, so the rows of one
   * fiscal year land together or not at all. Deliberately not Prisma's
   * `createMany`: the created rows are returned, because the caller — and its
   * tests — need the ids of the grid it just opened. */
  createMany(periods: FiscalPeriodCreateInput[]): Promise<FiscalPeriod[]>;
  /** Throws if the id does not exist, the same way Prisma's own
   * `updateOrThrow`-shaped calls do -- every caller has already loaded the
   * period and checked its status, so a miss here means the row vanished
   * mid-transaction, which is not an ordinary failure mode. */
  updateStatus(id: string, data: FiscalPeriodStatusUpdate): Promise<FiscalPeriod>;
}

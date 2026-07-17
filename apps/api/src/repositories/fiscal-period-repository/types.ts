import type { FiscalPeriod } from '@prisma/client';

/**
 * Persistence for the Fiscal Period aggregate (Architecture BR-04, AR-06).
 * No current Service Layer consumer as of Phase 1B -- built ahead of need,
 * the same way the API contracts layer was built ahead of Phase 1C, since
 * this repository interface is explicitly part of the Phase 1B contract.
 * Contains no notion of which period an entry date "should" fall into --
 * that validation belongs to whichever future service enforces it.
 */
export interface FiscalPeriodRepository {
  findAll(): Promise<FiscalPeriod[]>;
  findById(id: string): Promise<FiscalPeriod | null>;
  /** The single period whose [periodStart, periodEnd] range contains the
   * given date (defaults to now) -- at most one row can ever match, since
   * fiscal periods are contiguous and non-overlapping by construction. */
  findContaining(date?: Date): Promise<FiscalPeriod | null>;
}

import type { FiscalPeriod } from '@prisma/client';
import type { ImportWriteContext } from '../../../repositories/import-unit-of-work/types.js';
import { issue } from '../csv.js';
import type { RowIssue } from '../types.js';

/**
 * THE most important rule on the importer: a row dated inside a closed or
 * locked fiscal period is REFUSED, by name, with the period stated.
 *
 * ── Why this exists when Trigger 10 already does ───────────────────────
 *
 * It is not a substitute for the trigger and must never become one.
 * Trigger 10 (`enforce_fiscal_period_lock`, ERRCODE P0009) is the
 * authority: it fires BEFORE INSERT on every journal entry, from every
 * path, and the importer neither disables it nor works around it. There is
 * no `session_replication_role` anywhere in this service, and a row that
 * somehow got past the check below still cannot be written.
 *
 * What this adds is the thing a trigger structurally cannot give: a
 * per-row answer, before anything is attempted. FR-200 requires "validation
 * with per-row errors" and a dry-run — and a dry-run writes nothing, so the
 * trigger never fires during one. Without this check, a founder importing
 * two years of history into a business that has closed last quarter would
 * get a clean dry-run and then a single database error naming one date, and
 * would have to bisect their own file to find the rest.
 *
 * The two defences answer different questions and both are needed:
 *
 *   this check   "which of my 400 rows are in a sealed period, and which
 *                 period is it?" — answered for every row at once, before
 *                 the file is committed.
 *   Trigger 10   "may this row be written?" — answered at the database,
 *                 for every path, whatever any service believes.
 *
 * ── Agreeing with the trigger about WHICH period a date falls in ───────
 *
 * A month grid can sit inside the seeded statutory year, so a date is often
 * contained by two periods and they can disagree about status. The trigger
 * resolves that by taking the LATEST-STARTING containing period; the
 * repository's `findContaining` documents that it "resolves overlap the way
 * Trigger 10 does" and is used here for exactly that reason, rather than a
 * second in-memory implementation of the same tie-break. Two answers to
 * "which period is this?" is how a check ends up passing rows the trigger
 * then rejects — the failure this file exists to prevent.
 *
 * Looked up once per DISTINCT DATE rather than once per row: a year of
 * daily transactions is a few hundred rows and at most a few hundred dates,
 * and an import of one day's takings is one lookup.
 */
export interface PeriodGuard {
  /** The issue this date raises, or null when the date may be posted. */
  check(date: Date, rowNumber: number, field: string): RowIssue | null;
}

const SEALED = new Set(['CLOSED', 'LOCKED']);

export async function buildPeriodGuard(
  ctx: ImportWriteContext,
  dates: readonly Date[],
): Promise<PeriodGuard> {
  const byDate = new Map<number, FiscalPeriod | null>();
  const distinct = [...new Set(dates.map((date) => date.getTime()))];
  for (const time of distinct) {
    byDate.set(time, await ctx.fiscalPeriodRepository.findContaining(new Date(time)));
  }

  return {
    check(date, rowNumber, field) {
      const period = byDate.get(date.getTime());
      // No period covers this date, which Trigger 10 deliberately ALLOWS —
      // its own comment says so, and the reason is that rejecting would make
      // every entry outside the current statutory year fail. Historical
      // transactions are the single largest population of such dates, so an
      // importer that refused them would refuse its main use.
      if (!period) return null;

      const stamp = (value: Date) => value.toISOString().slice(0, 10);

      if (SEALED.has(period.status)) {
        return issue(
          rowNumber,
          field,
          `This row is dated ${stamp(date)}, which falls in a period that has already been ` +
            `${period.status === 'LOCKED' ? 'locked' : 'closed'} ` +
            `(${stamp(period.periodStart)} to ${stamp(period.periodEnd)}). Nothing can be added ` +
            'to a period once it is sealed — the figures you have already reported for it would ' +
            'stop being true. Import this row dated in an open period as a correction instead, ' +
            'or leave it out.',
        );
      }

      if (period.status === 'CLOSING') {
        return issue(
          rowNumber,
          field,
          `This row is dated ${stamp(date)}, which falls in a period that is being closed right ` +
            `now (${stamp(period.periodStart)} to ${stamp(period.periodEnd)}). Only the closing ` +
            'work itself can be added while that is happening. Finish the close, then import ' +
            'this row dated in an open period.',
        );
      }

      return null;
    },
  };
}

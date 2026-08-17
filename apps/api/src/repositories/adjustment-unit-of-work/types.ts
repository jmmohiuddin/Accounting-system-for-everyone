import type { JournalWriteContext } from '../journal-unit-of-work/types.js';
import type { PrepaidItemRepository } from '../prepaid-item-repository/types.js';
import type { DeferredRevenueItemRepository } from '../deferred-revenue-repository/types.js';
import type { AdjustmentScheduleRepository } from '../adjustment-schedule-repository/types.js';

/** Everything an Adjustment write needs, all scoped to the SAME open
 * database transaction -- extends JournalWriteContext (not a separate,
 * parallel shape) so the exact `postWithinTransaction()` call Journal
 * Posting Service already exposes works unmodified here too. Mirrors
 * AssetWriteContext / ReceiptWriteContext exactly. */
export interface AdjustmentWriteContext extends JournalWriteContext {
  prepaidItemRepository: PrepaidItemRepository;
  deferredRevenueItemRepository: DeferredRevenueItemRepository;
  adjustmentScheduleRepository: AdjustmentScheduleRepository;
}

/**
 * A dedicated, narrowly-scoped unit of work for the composed atomic writes
 * the Adjustment Engine performs. All three registers share one context
 * because all three of its composed writes have the identical "one open
 * transaction, one journal post, one or more register writes" shape:
 *
 *  - creating a prepaid item: post the entry that created the asset
 *    (debit Prepaid, credit money), create the PrepaidItem row, and write
 *    its whole release schedule -- all three or none, or the ledger says
 *    money was spent while nothing plans to expense it;
 *  - creating a deferred revenue item: the exact mirror (AC-092);
 *  - firing one schedule row: post the adjusting entry and mark the row
 *    POSTED with a link to it. Splitting these two would be the specific
 *    way TR-JOB-01 breaks -- an entry posted, the row still SCHEDULED, and
 *    the next run posting it a second time.
 *
 * Deliberately its own file rather than generalized with the other nine
 * units of work (founder decision 2026-07-23, still standing: "Keep
 * repositories, CRUD services and UnitOfWork separate").
 */
export interface AdjustmentUnitOfWork {
  runSerializable<T>(fn: (ctx: AdjustmentWriteContext) => Promise<T>): Promise<T>;
}

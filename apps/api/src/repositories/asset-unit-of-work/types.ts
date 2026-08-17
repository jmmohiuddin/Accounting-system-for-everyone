import type { JournalWriteContext } from '../journal-unit-of-work/types.js';
import type { AssetRepository } from '../asset-repository/types.js';
import type { DepreciationScheduleRepository } from '../depreciation-schedule-repository/types.js';

/** Everything an Asset write needs, all scoped to the SAME open database
 * transaction -- extends JournalWriteContext (not a separate, parallel
 * shape) so the exact same postWithinTransaction() call Journal Posting
 * Service already exposes for its own composed writes works unmodified
 * here too. Mirrors PaymentWriteContext/ReceiptWriteContext exactly. */
export interface AssetWriteContext extends JournalWriteContext {
  assetRepository: AssetRepository;
  /** Added for M12. An asset's ENTIRE depreciation schedule is written in
   * the same transaction as its acquisition posting: an asset whose money
   * left the bank but whose schedule was never written would depreciate
   * nothing, forever, and nothing would flag it — the ledger itself would
   * balance perfectly. That is precisely the reasoning that put
   * LoanScheduleRepository into LoanWriteContext. */
  depreciationScheduleRepository: DepreciationScheduleRepository;
}

/**
 * A dedicated, narrowly-scoped unit of work for the composed atomic writes
 * an Asset needs, at four points in its life:
 *  - acquisition: post the ASSET_CONVERSION journal entry, create the Asset
 *    row referencing it, and write the whole DepreciationSchedule (founder
 *    decision 2026-07-27: "Creating an asset must atomically create the
 *    Asset Register row, call recordAssetConversion, link
 *    acquisitionJournalEntryId" -- the standalone Asset Conversion workflow
 *    this replaced is removed entirely, so the ledger and this register can
 *    never diverge).
 *  - disposal: post the ASSET_DISPOSAL journal entry and update the same
 *    Asset row with its disposal fields (founder decision 2026-07-27:
 *    "Each asset can only be disposed once").
 *  - depreciation posting (FR-114): post one period's entry and link the
 *    schedule row to it. These must commit together or TR-JOB-01's
 *    never-post-twice guarantee is only as good as the gap between two
 *    transactions.
 *  - schedule regeneration: rewrite the unposted tail of a schedule
 *    together with the Asset row's revised terms, so an asset can never
 *    hold terms its schedule was not built from.
 *
 * All four share the identical "one open transaction, one journal post, one
 * or two repository writes" shape -- exactly why they share one unit of
 * work instead of four -- but this stays deliberately its own file, NOT
 * generalized with ReceiptUnitOfWork or PaymentUnitOfWork (founder
 * decision 2026-07-23, still standing: "Keep repositories, CRUD services
 * and UnitOfWork separate").
 */
export interface AssetUnitOfWork {
  runSerializable<T>(fn: (ctx: AssetWriteContext) => Promise<T>): Promise<T>;
}

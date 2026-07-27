import type { JournalWriteContext } from '../journal-unit-of-work/types.js';
import type { AssetRepository } from '../asset-repository/types.js';

/** Everything an Asset write needs, all scoped to the SAME open database
 * transaction -- extends JournalWriteContext (not a separate, parallel
 * shape) so the exact same postWithinTransaction() call Journal Posting
 * Service already exposes for its own composed writes works unmodified
 * here too. Mirrors PaymentWriteContext/ReceiptWriteContext exactly. */
export interface AssetWriteContext extends JournalWriteContext {
  assetRepository: AssetRepository;
}

/**
 * A dedicated, narrowly-scoped unit of work for TWO composed atomic
 * writes an Asset can need, at two different points in its life:
 *  - acquisition: post the ASSET_CONVERSION journal entry and create the
 *    Asset row referencing it (founder decision 2026-07-27: "Creating an
 *    asset must atomically create the Asset Register row, call
 *    recordAssetConversion, link acquisitionJournalEntryId" -- the
 *    standalone Asset Conversion workflow this replaced is removed
 *    entirely, so the ledger and this register can never diverge).
 *  - disposal: post the ASSET_DISPOSAL journal entry and update the same
 *    Asset row with its disposal fields (founder decision 2026-07-27:
 *    "Each asset can only be disposed once").
 *
 * Both share the identical "one open transaction, one journal post, one
 * repository write" shape -- exactly why they share one unit of work
 * instead of two -- but this stays deliberately its own file, NOT
 * generalized with ReceiptUnitOfWork or PaymentUnitOfWork (founder
 * decision 2026-07-23, still standing: "Keep repositories, CRUD services
 * and UnitOfWork separate").
 */
export interface AssetUnitOfWork {
  runSerializable<T>(fn: (ctx: AssetWriteContext) => Promise<T>): Promise<T>;
}

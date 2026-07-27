import type { Asset, AssetCategory, AssetStatus } from '@prisma/client';

export interface CreateAssetInput {
  name: string;
  category: AssetCategory;
  /** Defaults to today. */
  purchaseDate?: Date;
  cost: string;
  /** Which Money Location funded the purchase -- not stored on the
   * Asset row itself (it already lives on the acquisition journal
   * entry's own line, same as every other domain row in this codebase
   * that never duplicates a fact journal_lines already carries). */
  moneyAccountId: string;
  notes?: string;
  createdByFounderId: string;
}

/** Non-financial edits only. `status` is restricted to IN_USE/IDLE here
 * -- SOLD/DISPOSED only ever happen through `disposeAsset`, the one
 * atomic write that also creates the disposal journal entry. */
export interface UpdateAssetInput {
  name?: string;
  category?: AssetCategory;
  notes?: string;
  status?: Extract<AssetStatus, 'IN_USE' | 'IDLE'>;
}

export interface DisposeAssetInput {
  assetId: string;
  /** Money actually received -- '0.00' for a scrapped/donated asset
   * with no proceeds (founder decision 2026-07-27 treats "sold" and
   * "disposed" as the same tracked accounting event, distinguished by
   * `targetStatus`, not by a different posting shape). */
  disposalProceeds: string;
  /** Required only when disposalProceeds > 0. */
  moneyAccountId?: string;
  targetStatus: Extract<AssetStatus, 'SOLD' | 'DISPOSED'>;
  disposedByFounderId: string;
  /** Defaults to today. */
  entryDate?: Date;
}

export interface AssetListFilter {
  includeArchived?: boolean;
  category?: AssetCategory;
  status?: AssetStatus;
  tagId?: string;
}

/**
 * Company Asset Register (Architecture §13, founder decisions
 * 2026-07-27). V1 scope: acquisition, disposal, status, classification,
 * tags, search -- depreciation (AS-03/AS-04) is explicitly deferred, so
 * every asset's net book value equals its original cost for as long as
 * this module exists in its current form.
 *
 * `acquireAsset` and `disposeAsset` are both atomic with their own
 * journal entry (AssetUnitOfWork) -- the standalone Asset Conversion
 * posting workflow this replaced is removed entirely, so the ledger and
 * this register can never diverge (founder decision 2026-07-27).
 */
export interface AssetRegisterService {
  acquireAsset(input: CreateAssetInput): Promise<Asset>;
  listAssets(filter?: AssetListFilter): Promise<Asset[]>;
  /** Throws NotFoundError when no such Asset exists. */
  getAsset(id: string): Promise<Asset>;
  updateAsset(id: string, input: UpdateAssetInput): Promise<Asset>;
  archiveAsset(id: string): Promise<void>;
  /** Atomic: posts the disposal journal entry and updates the Asset row
   * together. Rejects a second call against an already-disposed asset
   * (founder decision: "Each asset can only be disposed once"). */
  disposeAsset(input: DisposeAssetInput): Promise<Asset>;
}

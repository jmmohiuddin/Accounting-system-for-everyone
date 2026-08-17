import type {
  Asset,
  AssetCategory,
  AssetClass,
  AssetStatus,
  DepreciationMethod,
} from '@prisma/client';

export interface CreateAssetInput {
  name: string;
  description?: string;
  /** The category ROW (FR-112), not an enum member. Its `assetClass`
   * decides whether this is a depreciating fixed asset or an amortizing
   * intangible, and its defaults fill in any term the caller leaves out. */
  categoryId: string;
  /** Defaults to today. */
  purchaseDate?: Date;
  /** When the asset became READY FOR USE — the date depreciation starts
   * from. Defaults to the purchase date, which is right for the great
   * majority of assets and wrong for a machine that is commissioned weeks
   * after it arrives, which is exactly why it is a separate field. */
  inServiceDate?: Date;
  cost: string;
  /** Defaults to 0.00. */
  salvageValue?: string;
  /** Defaults to the category's `defaultUsefulLifeMonths` (FR-112). */
  usefulLifeMonths?: number;
  /** Intangibles only (FR-120). TR-DEP-02 amortizes over the shorter of
   * this and the useful life, and states which governed. */
  legalLifeMonths?: number;
  /** Defaults to the category's `defaultDepreciationMethod` (FR-112). */
  depreciationMethod?: DepreciationMethod;
  /** UNITS_OF_PRODUCTION only, and mandatory for it. */
  totalExpectedUnits?: string;
  /** Which Money Location funded the purchase -- not stored on the
   * Asset row itself (it already lives on the acquisition journal
   * entry's own line, same as every other domain row in this codebase
   * that never duplicates a fact journal_lines already carries). */
  moneyAccountId: string;
  notes?: string;
  createdByFounderId: string;
}

/** Non-financial edits only.
 *
 * `status` is NOT here at all any more, and that is the change: the old
 * enum let a caller set IN_USE or IDLE through this path, which conflated
 * an operational fact with an accounting one. The operational half is now
 * `inUse`; the accounting half (ACTIVE / FULLY_DEPRECIATED / DISPOSED) is
 * never set by hand — it is a statement about the ledger, written by the
 * depreciation engine and by `disposeAsset`.
 *
 * The depreciation TERMS are not here either: changing one without
 * rebuilding the schedule would leave an asset holding terms its own plan
 * was not built from, so they go through
 * `DepreciationService.reviseTerms`, which does both in one transaction. */
export interface UpdateAssetInput {
  name?: string;
  description?: string;
  categoryId?: string;
  notes?: string;
  inUse?: boolean;
}

export interface DisposeAssetInput {
  assetId: string;
  /** Money actually received -- '0.00' for a scrapped/donated asset
   * with no proceeds (founder decision 2026-07-27 treats "sold" and
   * "disposed" as the same tracked accounting event; with the new
   * AssetStatus there is one terminal value and whether it was a SALE is
   * stated by this figure rather than by a second label that could
   * contradict it). */
  disposalProceeds: string;
  /** Required only when disposalProceeds > 0. */
  moneyAccountId?: string;
  disposedByFounderId: string;
  /** Defaults to today. */
  entryDate?: Date;
}

export interface AssetListFilter {
  includeArchived?: boolean;
  categoryId?: string;
  assetClass?: AssetClass;
  status?: AssetStatus;
  tagId?: string;
}

export interface CreateAssetCategoryInput {
  name: string;
  assetClass: AssetClass;
  defaultUsefulLifeMonths: number;
  defaultDepreciationMethod?: DepreciationMethod;
}

/** FR-112's "editable". `name` is absent deliberately: it is the key an
 * asset was classified by and the label every historical schedule was
 * generated under, so renaming it would silently restate what a past
 * classification meant. */
export interface UpdateAssetCategoryInput {
  defaultUsefulLifeMonths?: number;
  defaultDepreciationMethod?: DepreciationMethod;
}

/**
 * Company Asset Register (Architecture §13, founder decisions
 * 2026-07-27) — now also the intangible register (FR-120).
 *
 * Depreciation is NO LONGER DEFERRED. An asset's net book value is
 * `cost − accumulated depreciation`, where accumulated depreciation is
 * read from the LEDGER per asset (`accumulated-depreciation.ts`), and the
 * schedule that produces it is generated here at acquisition and posted by
 * `DepreciationService`.
 *
 * `acquireAsset` and `disposeAsset` are both atomic with their own
 * journal entry (AssetUnitOfWork) -- the standalone Asset Conversion
 * posting workflow this replaced is removed entirely, so the ledger and
 * this register can never diverge (founder decision 2026-07-27).
 * `acquireAsset` now also writes the WHOLE depreciation schedule in that
 * same transaction, for the same reason: an asset whose money left the
 * bank but whose schedule was never written would depreciate nothing,
 * forever, and nothing would flag it.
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

  /** FR-112 — the categories, and their editable default lives. */
  listCategories(filter?: {
    includeArchived?: boolean;
    assetClass?: AssetClass;
  }): Promise<AssetCategory[]>;
  createCategory(input: CreateAssetCategoryInput): Promise<AssetCategory>;
  updateCategory(id: string, input: UpdateAssetCategoryInput): Promise<AssetCategory>;
  archiveCategory(id: string): Promise<void>;
}

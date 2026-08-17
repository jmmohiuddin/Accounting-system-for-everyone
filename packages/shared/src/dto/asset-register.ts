import type { IsoDateString, MoneyString } from '../common.js';
import type {
  AssetClass,
  AssetStatus,
  DepreciationMethod,
  GoverningLife,
  SchedulePostingStatus,
} from '../enums.js';

/** Company Asset Register (Architecture §13, founder decisions
 * 2026-07-27) and, from M13, the intangible register (FR-120).
 *
 * **Depreciation is no longer deferred.** An asset's net book value is
 * `cost − accumulated depreciation`, where accumulated depreciation is
 * read from the LEDGER per asset — never from this DTO, and never from the
 * schedule, which is a forward-looking plan and can be ahead of what has
 * actually posted.
 *
 * An Asset's own acquisition already moves the ledger (unlike Invoice/
 * Bill, which are metadata-only until a child Receipt/Payment posts) —
 * `acquisitionJournalEntryId` is mandatory from the moment the row
 * exists. `disposalJournalEntryId` is nullable and set exactly once
 * (founder decision: "Each asset can only be disposed once"). */

export interface AssetDto {
  id: string;
  /** FA-0001 for a fixed asset, IA-0001 for an intangible. Unique. */
  assetNumber: string;
  name: string;
  description: string | null;
  assetClass: AssetClass;
  categoryId: string;
  /** Denormalized for display only — resolved by the API so a list of
   * forty assets is not forty category lookups in the browser. */
  categoryName: string;
  status: AssetStatus;
  /** The operational fact the old `AssetStatus` conflated with the
   * accounting one. An idle asset still depreciates. */
  inUse: boolean;

  /** When it was bought. */
  purchaseDate: IsoDateString;
  /** When it became ready for use — the date depreciation starts from, and
   * the only thing that decides which calendar month is period 1. */
  inServiceDate: IsoDateString;

  cost: MoneyString;
  /** What it is expected to be worth at the end of its useful life.
   * Depreciation never takes book value below it (TR-DEP-01). */
  salvageValue: MoneyString;
  usefulLifeMonths: number;
  /** Intangibles only (FR-120): how long the LAW protects it. */
  legalLifeMonths: number | null;
  depreciationMethod: DepreciationMethod;
  /** Units of production only. Not money — a count, carried at 4dp. */
  totalExpectedUnits: string | null;

  /** The three accounts this asset's postings land in, resolved by role at
   * acquisition and pinned. Exposed so the UI can link to them. */
  assetAccountId: string;
  accumulatedAccountId: string;
  expenseAccountId: string;

  notes: string | null;
  acquisitionJournalEntryId: string;
  createdByFounderId: string;
  disposalJournalEntryId: string | null;
  disposalProceeds: MoneyString | null;
  /** The business-effective date of the disposal, which may be backdated —
   * a different fact from `disposedAt`, the server timestamp of the
   * action. */
  disposalDate: IsoDateString | null;
  disposedAt: IsoDateString | null;
  disposedByFounderId: string | null;
  archivedAt: IsoDateString | null;
  createdAt: IsoDateString;
}

/** FR-112: "Default useful lives per category, editable." This replaced
 * the five-member `AssetCategory` enum — an enum member cannot carry an
 * editable default. */
export interface AssetCategoryDto {
  id: string;
  name: string;
  assetClass: AssetClass;
  defaultUsefulLifeMonths: number;
  defaultDepreciationMethod: DepreciationMethod;
  archivedAt: IsoDateString | null;
}

export interface CreateAssetCategoryInputDto {
  name: string;
  assetClass: AssetClass;
  defaultUsefulLifeMonths: number;
  defaultDepreciationMethod?: DepreciationMethod;
}

/** `name` is deliberately absent: it is the label every historical
 * classification was made under, and renaming it would silently restate
 * what a past classification meant. */
export interface UpdateAssetCategoryInputDto {
  defaultUsefulLifeMonths?: number;
  defaultDepreciationMethod?: DepreciationMethod;
}

export interface CreateAssetInputDto {
  name: string;
  description?: string;
  categoryId: string;
  /** YYYY-MM-DD; defaults to today. */
  purchaseDate?: string;
  /** YYYY-MM-DD; defaults to the purchase date. */
  inServiceDate?: string;
  cost: string;
  /** Defaults to '0.00'. */
  salvageValue?: string;
  /** Defaults to the category's editable default (FR-112). */
  usefulLifeMonths?: number;
  /** Intangibles only. */
  legalLifeMonths?: number;
  /** Defaults to the category's editable default (FR-112). */
  depreciationMethod?: DepreciationMethod;
  /** Units of production only, and mandatory for it. */
  totalExpectedUnits?: string;
  /** Which Money Location funded the purchase. */
  moneyAccountId: string;
  notes?: string;
}

/** Non-financial edits only.
 *
 * `status` is gone from this shape entirely: the accounting lifecycle is a
 * statement about the ledger, written by the depreciation engine and by
 * disposal, never set by hand. The operational IN_USE/IDLE toggle it used
 * to carry is `inUse`. The depreciation TERMS are not here either — they
 * go through `PATCH /assets/:id/depreciation`, which rebuilds the schedule
 * in the same transaction, because an asset holding terms its own plan was
 * not built from is a silent inconsistency. */
export interface UpdateAssetInputDto {
  name?: string;
  description?: string;
  categoryId?: string;
  notes?: string;
  inUse?: boolean;
}

/** FR-112's "editable", for one asset. Complete, never partial: the
 * schedule is regenerated from exactly these values. */
export interface ReviseDepreciationTermsInputDto {
  salvageValue: string;
  usefulLifeMonths: number;
  legalLifeMonths?: number | null;
  depreciationMethod: DepreciationMethod;
  totalExpectedUnits?: string | null;
}

export interface DisposeAssetInputDto {
  /** '0.00' for a scrapped/donated asset with no proceeds. */
  disposalProceeds: string;
  /** Required only when disposalProceeds > 0. */
  moneyAccountId?: string;
  /** YYYY-MM-DD; defaults to today. */
  entryDate?: string;
}

// ── Depreciation (FR-113, FR-114) ──────────────────────────────────────

/** One period of the plan. FR-113: viewable IN FULL before it posts. */
export interface DepreciationScheduleRowDto {
  id: string;
  periodNumber: number;
  periodStart: IsoDateString;
  periodEnd: IsoDateString;
  openingBookValue: MoneyString;
  depreciationAmount: MoneyString;
  accumulatedDepreciation: MoneyString;
  closingBookValue: MoneyString;
  /** Units of production only. */
  unitsThisPeriod: string | null;
  governingLife: GoverningLife;
  status: SchedulePostingStatus;
  journalEntryId: string | null;
  postedAt: IsoDateString | null;
}

/** TR-DEP-02 / FR-121 — the term, which life governed, and the sentence
 * explaining why. Built on the SERVER, next to the arithmetic it explains,
 * for the same reason TR-TXN-03 generates its confirmation from the posted
 * entry: an explanation assembled in a different codebase eventually
 * disagrees with the figure it describes. */
export interface DepreciationTermDto {
  months: number;
  governedBy: GoverningLife;
  usefulLifeMonths: number;
  legalLifeMonths: number | null;
  explanation: string;
}

export interface AssetScheduleDto {
  asset: AssetDto;
  schedule: DepreciationScheduleRowDto[];
  term: DepreciationTermDto;
}

export interface PostedDepreciationPeriodDto {
  scheduleId: string;
  assetId: string;
  assetNumber: string;
  assetName: string;
  periodNumber: number;
  periodEnd: IsoDateString;
  amount: MoneyString;
  entryId: string;
  referenceNumber: string;
  /** True when this posting took the asset to FULLY_DEPRECIATED. */
  completedAsset: boolean;
}

export interface SkippedDepreciationPeriodDto {
  scheduleId: string;
  assetId: string;
  assetName: string;
  periodNumber: number;
  periodEnd: IsoDateString;
  reason: string;
}

export interface FailedDepreciationPeriodDto {
  scheduleId: string;
  assetId: string;
  assetName: string;
  periodNumber: number;
  periodEnd: IsoDateString;
  message: string;
}

/** FR-114. Three outcomes, reported separately and never merged: a period
 * that depreciates nothing is not a failure, and a period a locked fiscal
 * period refused is not a success. */
export interface PostDepreciationResultDto {
  posted: PostedDepreciationPeriodDto[];
  skipped: SkippedDepreciationPeriodDto[];
  failed: FailedDepreciationPeriodDto[];
  remaining: number;
}

// ── Disposal preview (FR-115, TR-DEP-03) ───────────────────────────────

export interface DisposalPreviewLineDto {
  label: string;
  side: 'DEBIT' | 'CREDIT';
  amount: MoneyString;
}

export interface DisposalPreviewDto {
  assetId: string;
  cost: MoneyString;
  accumulatedDepreciation: MoneyString;
  netBookValue: MoneyString;
  proceeds: MoneyString;
  gainLoss: MoneyString;
  outcome: 'GAIN' | 'LOSS' | 'NEITHER';
  /** The exact lines the disposal would post, so the preview and the
   * posting cannot disagree about what is about to happen. */
  lines: DisposalPreviewLineDto[];
  /** FR-115's "with that reasoning shown", as steps rather than one
   * paragraph, so a reader can find the step they disagree with. */
  reasoning: string[];
}

// ── The supporting schedule (FR-116, FR-123) ───────────────────────────

export interface AssetScheduleFiguresDto {
  cost: MoneyString;
  additions: MoneyString;
  disposals: MoneyString;
  depreciationForPeriod: MoneyString;
  accumulatedDepreciation: MoneyString;
  netBookValue: MoneyString;
}

export interface AssetScheduleReportLineDto extends AssetScheduleFiguresDto {
  assetId: string;
  assetNumber: string;
  name: string;
  method: DepreciationMethod;
}

export interface AssetScheduleReportCategoryDto extends AssetScheduleFiguresDto {
  categoryId: string;
  categoryName: string;
  assets: AssetScheduleReportLineDto[];
}

export interface AssetScheduleReportDto {
  asOf: IsoDateString;
  assetClass: AssetClass;
  title: string;
  categories: AssetScheduleReportCategoryDto[];
  totals: AssetScheduleFiguresDto;
}

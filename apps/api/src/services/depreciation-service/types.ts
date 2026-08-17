import type {
  Asset,
  AssetClass,
  DepreciationMethod,
  DepreciationSchedule,
  Prisma,
} from '@prisma/client';

/** An asset and its complete plan — what FR-113 requires be viewable
 * IN FULL before anything posts. */
export interface AssetWithSchedule {
  asset: Asset;
  schedule: DepreciationSchedule[];
  /** TR-DEP-02 / FR-121, rendered rather than left to the reader: which
   * life governed, how long the term therefore is, and the sentence that
   * explains it. Always present, including for tangible assets, where it
   * says so plainly. */
  term: TermExplanation;
}

export interface TermExplanation {
  months: number;
  governedBy: 'USEFUL' | 'LEGAL' | 'EQUAL';
  usefulLifeMonths: number;
  legalLifeMonths: number | null;
  /** One sentence, generated from the two lives — FR-121's "with the
   * system stating which life governs **and why**". */
  explanation: string;
}

/** One period, posted. */
export interface PostedPeriod {
  scheduleId: string;
  assetId: string;
  assetNumber: string;
  assetName: string;
  periodNumber: number;
  periodEnd: Date;
  amount: Prisma.Decimal;
  entryId: string;
  referenceNumber: string;
  /** True when this posting took the asset to FULLY_DEPRECIATED. */
  completedAsset: boolean;
}

/** One period that had nothing to post. A zero-amount period is not a
 * failure and must not be reported as one — it is a period that correctly
 * produces no entry (the posting gateway rejects an entry whose every line
 * is zero, and rightly so), closed as SKIPPED so the job moves past it
 * rather than retrying it forever. */
export interface SkippedPeriod {
  scheduleId: string;
  assetId: string;
  assetName: string;
  periodNumber: number;
  periodEnd: Date;
  reason: string;
}

/** One period that could not post. The commonest real cause is a LOCKED
 * fiscal period: the row is dated inside a month that has been closed, and
 * Trigger 10 refuses it. That is a correct refusal and a real problem, so
 * it is reported per row and the run continues — one asset's closed month
 * must not stop forty other assets from depreciating. */
export interface FailedPeriod {
  scheduleId: string;
  assetId: string;
  assetName: string;
  periodNumber: number;
  periodEnd: Date;
  message: string;
}

export interface PostDepreciationResult {
  posted: PostedPeriod[];
  skipped: SkippedPeriod[];
  failed: FailedPeriod[];
  /** Still due after this run — nonzero when `limit` capped the run, or
   * when something failed. */
  remaining: number;
}

export interface PostDuePeriodsInput {
  /** Only periods that have ENDED on or before this date. Defaults, in the
   * caller, to today. */
  onOrBefore: Date;
  /** Narrow to a single asset. */
  assetId?: string;
  /** Cap on rows posted in one run. */
  limit?: number;
}

/** TR-DEP-03's preview: the numbers AND the reasoning, because FR-115
 * requires the gain or loss be shown as "whatever makes the entry balance"
 * rather than asserted. */
export interface DisposalPreview {
  assetId: string;
  cost: Prisma.Decimal;
  accumulatedDepreciation: Prisma.Decimal;
  netBookValue: Prisma.Decimal;
  proceeds: Prisma.Decimal;
  /** `proceeds − netBookValue`. Positive is a gain, negative a loss, zero
   * neither — and zero produces NO gain/loss line at all. */
  gainLoss: Prisma.Decimal;
  outcome: 'GAIN' | 'LOSS' | 'NEITHER';
  /** The exact lines the disposal would post, in order, so the preview and
   * the posting cannot disagree about what is about to happen. */
  lines: DisposalPreviewLine[];
  /** The plain-language derivation FR-115 asks to be shown. */
  reasoning: string[];
}

export interface DisposalPreviewLine {
  label: string;
  side: 'DEBIT' | 'CREDIT';
  amount: Prisma.Decimal;
}

/**
 * FR-116 (fixed assets) and FR-123 (intangibles) — the supporting schedule
 * an accountant expects, one row per category and one total.
 *
 * Every figure is derived from the LEDGER for the accumulated column and
 * from the register for cost, so the report cannot claim depreciation the
 * ledger does not hold (A2 for the half that is derivable; §4.10's
 * documented exception for the half that is a plan).
 */
export interface AssetScheduleReport {
  asOf: Date;
  assetClass: AssetClass;
  /** 'Fixed Asset Schedule' / 'Intangible Assets Schedule'. */
  title: string;
  categories: AssetScheduleCategory[];
  totals: AssetScheduleFigures;
}

export interface AssetScheduleCategory extends AssetScheduleFigures {
  categoryId: string;
  categoryName: string;
  assets: AssetScheduleLine[];
}

export interface AssetScheduleLine extends AssetScheduleFigures {
  assetId: string;
  assetNumber: string;
  name: string;
  method: DepreciationMethod;
}

export interface AssetScheduleFigures {
  /** Cost of everything still held at the as-of date. */
  cost: Prisma.Decimal;
  /** Cost of assets acquired within the reporting window. */
  additions: Prisma.Decimal;
  /** Cost of assets disposed within the reporting window. */
  disposals: Prisma.Decimal;
  /** Depreciation POSTED within the reporting window. */
  depreciationForPeriod: Prisma.Decimal;
  /** Accumulated depreciation at the as-of date. */
  accumulatedDepreciation: Prisma.Decimal;
  /** `cost − accumulatedDepreciation`. */
  netBookValue: Prisma.Decimal;
}

export interface AssetScheduleReportInput {
  /** Defaults to today. */
  asOf?: Date;
  /** The start of the "additions / disposals / depreciation for the period"
   * window. Defaults to the start of the fiscal year containing `asOf`. */
  from?: Date;
  assetClass?: AssetClass;
}

/** The complete set of depreciation terms, revised together (FR-112's
 * "editable"). Never partial — see `ReviseDepreciationTermsData`. */
export interface ReviseTermsInput {
  assetId: string;
  salvageValue: string;
  usefulLifeMonths: number;
  legalLifeMonths?: number | null;
  depreciationMethod: DepreciationMethod;
  totalExpectedUnits?: string | null;
  revisedByFounderId: string;
}

/**
 * The Depreciation Engine (TRD §5.5).
 *
 * ── Where the schedule is GENERATED, and why not here ───────────────────
 *
 * `generateSchedule` in §5.5's interface list is a PURE FUNCTION and lives
 * in `schedule.ts`, not on this service. AssetRegisterService calls it
 * directly at acquisition, inside the same transaction as the acquisition
 * posting, because an asset whose schedule was written in a second
 * transaction can exist for a moment with no plan — and if that second
 * transaction fails, forever.
 *
 * What lives HERE is everything that touches the ledger or a stored row:
 * posting a period, regenerating a schedule around rows that have already
 * posted, previewing a disposal, and the FR-116/FR-123 report.
 */
export interface DepreciationService {
  /** FR-113: the whole plan, plus TR-DEP-02's explanation of the term. */
  getSchedule(assetId: string): Promise<AssetWithSchedule>;

  /**
   * FR-114 — post every period that has ended and not yet posted.
   *
   * Idempotent by the DATA, not by the runner (see
   * `DepreciationScheduleRepository`'s header): calling this twice in a row
   * posts the second time nothing, because a row that has posted is no
   * longer SCHEDULED and is therefore no longer a candidate.
   */
  postDuePeriods(input: PostDuePeriodsInput): Promise<PostDepreciationResult>;

  /** FR-114's "review-before-post": one named row, on demand. Returns null
   * when that row has already posted — which is a no-op, not an error, for
   * the same reason a second run of the job is. */
  postOnePeriod(scheduleId: string): Promise<PostedPeriod | SkippedPeriod | null>;

  /**
   * TRD §4.10's controlled regeneration: revise an asset's terms and
   * rebuild the plan around them, **preserving every POSTED row and
   * recalculating only future ones**.
   */
  reviseTerms(input: ReviseTermsInput): Promise<AssetWithSchedule>;

  /** TR-DEP-03 / FR-115 — the numbers and the reasoning, without posting. */
  previewDisposal(assetId: string, proceeds: string): Promise<DisposalPreview>;

  /** FR-116 and FR-123. */
  getAssetScheduleReport(input?: AssetScheduleReportInput): Promise<AssetScheduleReport>;
}

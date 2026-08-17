import type {
  ChecklistItemStatus,
  ClosePeriodRun,
  CloseRunStatus,
  FiscalPeriod,
  FiscalPeriodType,
  JournalEntryType,
  Prisma,
} from '@prisma/client';
import type { JournalEntryWithLines, JournalLineInput } from '../journal-posting/types.js';

// ── Checklist (FR-140) ───────────────────────────────────────────────────

/**
 * The checklist steps this build actually ships, in dependency order.
 *
 * FR-140's full sequence also names "post adjusting entries (accruals,
 * prepaid releases, deferred recognition, depreciation, amortization,
 * inventory)". Only the steps whose engines exist today appear here, and
 * that omission is the deliberate part: a checklist item that cannot run is
 * worse than an absent one, because the user believes it ran. A step
 * rendered PENDING next to four that work reads as "not done yet", not as
 * "this feature does not exist", and a close signed off on that basis is a
 * close nobody actually performed.
 *
 * Adding a step when its engine lands means adding one entry to this array
 * (and, if it has a precondition, one case to `computeBlocker`) — nothing
 * else. `sequence` is the array index, so order here IS dependency order.
 */
export const CLOSE_CHECKLIST_STEPS = [
  {
    itemKey: 'RECONCILE_MONEY_LOCATIONS',
    label: 'Reconcile every money location against its statement',
  },
  {
    itemKey: 'REVIEW_ADJUSTED_TRIAL_BALANCE',
    label: 'Review the adjusted trial balance',
  },
  {
    itemKey: 'REVIEW_STATEMENTS',
    label: 'Review the statements for the period',
  },
  {
    itemKey: 'POST_CLOSING_ENTRIES',
    label: 'Post the closing entries',
  },
  {
    itemKey: 'LOCK_PERIOD',
    label: 'Lock the period',
  },
] as const;

export type CloseChecklistItemKey = (typeof CLOSE_CHECKLIST_STEPS)[number]['itemKey'];

/**
 * The two steps the ENGINE completes, never the user. Marking "post the
 * closing entries" done by hand would let a period be locked with no
 * closing entries in it — the checklist would say the work happened and
 * the ledger would say otherwise.
 */
export const ENGINE_OWNED_CHECKLIST_ITEMS: readonly CloseChecklistItemKey[] = [
  'POST_CLOSING_ENTRIES',
  'LOCK_PERIOD',
];

export interface ChecklistItemView {
  itemKey: string;
  label: string;
  sequence: number;
  status: ChecklistItemStatus;
  /** Why this step cannot proceed, in the user's language (FR-140: "each
   * step shows status and blockers"). Named, never a bare boolean — "3
   * money locations are unreconciled" is actionable; "blocked" is not.
   * Computed live on every read rather than only at write time, because a
   * blocker can clear through an action taken somewhere else entirely
   * (finishing a reconciliation, say) that this engine never sees. */
  blockerReason: string | null;
  skipReason: string | null;
  completedAt: Date | null;
  /** The item keys this one waits on — the dependency order made explicit
   * so a client can render it without re-deriving it from `sequence`. */
  dependsOn: string[];
  /** False for the two steps the engine completes itself. */
  userCompletable: boolean;
}

// ── Closing entries (FR-142) ─────────────────────────────────────────────

/** One temporary account's movement within the period being closed. */
export interface TemporaryAccountMovement {
  accountId: string;
  code: string;
  name: string;
  /** Movement over the period in the account's OWN normal direction —
   * `debit - credit` for a debit-normal account, `credit - debit` for a
   * credit-normal one. Straight from Balance Engine; this service never
   * re-derives the convention. */
  normalMovement: Prisma.Decimal;
  /** Derived from the account's `type`, never assumed. Load-bearing for
   * OWNER_DRAWINGS specifically: in this chart that role is bound to the
   * per-founder Profit Share accounts, which are CREDIT-normal, not the
   * textbook debit-normal contra-equity. */
  debitNormal: boolean;
}

/** A drawings account, plus the owner it belongs to. */
export interface OwnerDrawingsMovement extends TemporaryAccountMovement {
  founderId: string;
  /** Amount withdrawn in the period: `debit - credit`, whichever way the
   * account's normal side points. Positive for an ordinary withdrawal. */
  distribution: Prisma.Decimal;
}

/** Everything the four closing entries are computed from, gathered in one
 * read pass so the figures cannot drift between steps. */
export interface ClosingPlan {
  revenues: TemporaryAccountMovement[];
  expenses: TemporaryAccountMovement[];
  drawings: OwnerDrawingsMovement[];
  totalRevenue: Prisma.Decimal;
  totalExpense: Prisma.Decimal;
  /** `totalRevenue - totalExpense`. Negative is a loss, and step 3 inverts. */
  netIncome: Prisma.Decimal;
  totalDistributions: Prisma.Decimal;
}

// ── Post-close verification (TR-CLO-01) ──────────────────────────────────

export interface CloseVerificationCheck {
  id: string;
  name: string;
  passed: boolean;
  message: string;
  details?: unknown;
}

/** Stored verbatim on `ClosePeriodRun.verificationResult`, so a completed
 * close can be shown to have been checked rather than merely asserted.
 * Every monetary figure is a fixed-2dp string: this lands in JSONB, and a
 * `Prisma.Decimal` serialised into JSON would become a float. */
export interface CloseVerificationResult {
  passed: boolean;
  checkedAt: string;
  netIncome: string;
  distributions: string;
  retainedEarningsChange: string;
  incomeSummaryBalance: string;
  checks: CloseVerificationCheck[];
}

// ── Results ──────────────────────────────────────────────────────────────

export interface CloseRunWithChecklist {
  closeRun: ClosePeriodRun;
  fiscalPeriod: FiscalPeriod;
  checklist: ChecklistItemView[];
}

export interface ClosingEntriesResult {
  closeRun: ClosePeriodRun;
  fiscalPeriod: FiscalPeriod;
  /** In posting order: revenue, expenses, income summary, distributions.
   * A step with nothing to close posts no entry and is simply absent. */
  entries: JournalEntryWithLines[];
  plan: ClosingPlan;
  verification: CloseVerificationResult;
}

export interface ReopenPeriodResult {
  fiscalPeriod: FiscalPeriod;
  /** The abandoned run whose closing entries were reversed. */
  closeRun: ClosePeriodRun;
  reversalEntries: JournalEntryWithLines[];
  reason: string;
}

// ── Opening a fiscal year (FR-01, FR-146) ────────────────────────────────

export interface OpenFiscalYearInput {
  /** Labelled by the calendar year the fiscal year STARTS in — 2026 means
   * 2026-07-01 to 2027-06-30. See `fiscal-year.ts`. */
  fiscalYear: number;
  /** The granularity of the grid. MONTH by default, because FR-140 and PRD
   * §17.6 describe a MONTH-end close and a year opened at YEAR granularity
   * cannot be closed monthly without nesting a second grid inside it. */
  periodType?: FiscalPeriodType;
}

// ── Year-end rollforward (FR-146) ────────────────────────────────────────

/**
 * The figures that prove the new year opens where the old one ended.
 *
 * All four are READ, none are posted. The closing/opening pairs are equal by
 * construction — the rollforward writes no journal entry at all — and the
 * rollforward asserts that equality rather than assuming it, because the one
 * way FR-146 can go wrong is a second entry that moves the same money twice.
 */
export interface YearEndCarryForward {
  /** Retained Earnings as at the last day of the year being closed. */
  closingRetainedEarnings: Prisma.Decimal;
  /** Retained Earnings as at the first day of the newly opened year. */
  openingRetainedEarnings: Prisma.Decimal;
  /** Every EQUITY account summed, as at the last day of the closing year. */
  closingEquity: Prisma.Decimal;
  /** Every EQUITY account summed, as at the first day of the new year. */
  openingEquity: Prisma.Decimal;
}

export interface YearEndRollforwardResult {
  fiscalYear: number;
  nextFiscalYear: number;
  /** The period that was closed to trigger this — the last one of its year. */
  finalPeriod: FiscalPeriod;
  /** The new year's grid, in date order. Empty when the year was already
   * open, which makes the operation idempotent rather than an error. */
  openedPeriods: FiscalPeriod[];
  carryForward: YearEndCarryForward;
}

// ── Prior-period adjustment (FR-145, AC-188) ─────────────────────────────

export interface PriorPeriodAdjustmentInput {
  /** The CLOSED or LOCKED period this correction relates to. Stored on the
   * entry as its provenance, which is the cross-reference FR-145 asks for. */
  priorFiscalPeriodId: string;
  /** Where the correction actually posts. Defaults to today. Must land in a
   * period that still accepts postings — never in the period being corrected,
   * which is the entire point of the mechanism. */
  entryDate?: Date;
  /** Defaults to `FORMAL_EQUITY_ADJUSTMENT`, the only entry type meaning "a
   * deliberate, reasoned movement of equity" that does not already mean
   * something else — and the one a correction to a closed year's result
   * usually needs, since it is Retained Earnings that carries that result
   * forward. A caller correcting an ordinary revenue or expense misstatement
   * passes its own type; Trigger 2 remains the authority on which types may
   * touch an equity account. */
  entryType?: JournalEntryType;
  /** Mandatory. A correction to a sealed period with no stated reason is the
   * thing FR-145 exists to prevent. */
  reason: string;
  lines: JournalLineInput[];
}

export interface PriorPeriodAdjustmentResult {
  entry: JournalEntryWithLines;
  /** The sealed period the correction relates to — untouched. */
  priorPeriod: FiscalPeriod;
  /** The open period the correction actually landed in. */
  postedInPeriod: FiscalPeriod;
}

// ── Service ──────────────────────────────────────────────────────────────

/**
 * The Period Close engine (PRD M15, TR §5.7). The only code path allowed to
 * move a FiscalPeriod's status, and the only producer of `isClosing` journal
 * entries. Never writes to journal_entries/journal_lines directly — always
 * through Journal Posting Service (A1), and never re-implements the period
 * lock itself, which is Trigger 10's (TR-PER-01: the trigger is the
 * authority, service checks are defence in depth).
 */
export interface CloseService {
  /**
   * Every fiscal period, NEWEST FIRST.
   *
   * Every other method here is addressed by `fiscalPeriodId`, and until
   * this existed there was no way for a client to learn one — the whole
   * close module was unreachable from the UI for want of a list.
   *
   * Newest first because a period picker wants the period being worked on
   * at the top, and because the client must not re-sort financial data:
   * ordering decided in a component is ordering that can differ between two
   * screens showing the same list. `FiscalPeriodRepository.findAll()`
   * returns oldest-first — its own natural chronological order, which it is
   * right to keep — so the reversal is applied here rather than changing a
   * repository other callers already depend on.
   */
  listPeriods(): Promise<FiscalPeriod[]>;

  /**
   * The period containing today, or null if none does.
   *
   * Null is a real answer, not an error: a business whose last fiscal year
   * has ended and whose next has not been opened genuinely has no current
   * period, and saying so is more useful than throwing at a period picker
   * that is only trying to pick a default.
   *
   * Where periods overlap — the seeded statutory YEAR with a monthly period
   * nested inside it — the most specific wins, resolved identically to
   * Trigger 10. See `FiscalPeriodRepository.findContaining`.
   */
  currentPeriod(): Promise<FiscalPeriod | null>;

  /** Opens a close: creates the ClosePeriodRun, seeds its checklist, and
   * moves the period OPEN → CLOSING, after which Trigger 10 admits only
   * adjusting and closing entries. */
  startClose(fiscalPeriodId: string, startedByFounderId: string): Promise<CloseRunWithChecklist>;

  /** The dependency-ordered checklist with live-computed blockers (FR-140).
   * Read-only — safe to poll. */
  getChecklist(fiscalPeriodId: string): Promise<ChecklistItemView[]>;

  completeChecklistItem(
    fiscalPeriodId: string,
    itemKey: string,
    founderId: string,
  ): Promise<ChecklistItemView[]>;

  skipChecklistItem(
    fiscalPeriodId: string,
    itemKey: string,
    founderId: string,
    reason: string,
  ): Promise<ChecklistItemView[]>;

  /** The four closing steps as ONE atomic set, every entry `isClosing`,
   * followed by post-close verification in the same transaction. A failed
   * verification rolls the entries back and leaves the period CLOSING
   * (TR-CLO-01). On success the period becomes CLOSED — closed, but not yet
   * permanently sealed. */
  postClosingEntries(fiscalPeriodId: string, founderId: string): Promise<ClosingEntriesResult>;

  /** Seals the period (FR-143). Re-runs post-close verification as the gate,
   * so the lock can never outrun the check that justifies it. */
  lockPeriod(fiscalPeriodId: string, founderId: string): Promise<FiscalPeriod>;

  /** TR-CLO-02: reverses the closing entries as one linked set, restores
   * OPEN, and records actor and reason in the audit trail. */
  reopenPeriod(
    fiscalPeriodId: string,
    founderId: string,
    reason: string,
  ): Promise<ReopenPeriodResult>;

  /** Every close attempt for a period, newest first — a reopened-and-
   * reclosed period has more than one. */
  listCloseRuns(fiscalPeriodId: string): Promise<ClosePeriodRun[]>;

  /**
   * Opens a fiscal year by generating its whole period grid at once (FR-01,
   * and the half of FR-146 that says "opens the new fiscal year").
   *
   * Until this existed there was NO WAY TO CREATE A FISCAL PERIOD anywhere in
   * the product: the repository had no `create`, and the only period that had
   * ever existed was one row written by the seed. Once that year ended the
   * business could not keep books — Trigger 10's carve-out for dates no
   * period covers was the only thing standing between it and a hard stop.
   *
   * Generates a GRID, never a single row, because the two properties every
   * reader depends on are properties of a grid and not of a period:
   * contiguity (no gap between one period and the next) and non-overlap. The
   * database enforces the second (`fiscal_periods_no_overlap_*`); this
   * generates the first by construction (`buildPeriodGrid`).
   *
   * Refuses a year that already has periods rather than adding to it, so a
   * grid is always exactly one generation's output and a second call cannot
   * interleave a different granularity into an open year.
   */
  openFiscalYear(input: OpenFiscalYearInput, founderId: string): Promise<FiscalPeriod[]>;

  /**
   * FR-146 — year-end. Rolls retained earnings forward and opens the next
   * fiscal year.
   *
   * POSTS NOTHING. See the implementation's comment: retained earnings is a
   * PERMANENT account, the four closing entries have already moved this
   * year's result into it, and "rolling forward" is the absence of a
   * closing entry against it, not the presence of an extra one.
   */
  rollForwardYearEnd(fiscalPeriodId: string, founderId: string): Promise<YearEndRollforwardResult>;

  /**
   * FR-145 / AC-188 — a correction discovered after a period was sealed,
   * posted in the CURRENT open period and cross-referenced to the period it
   * relates to, rather than history being reopened.
   *
   * The refusal to post into the sealed period is Trigger 10's (ERRCODE
   * P0009), not this method's: the carve-out that lets an adjusting entry
   * through applies to `CLOSING` only, never to `CLOSED` or `LOCKED`. This
   * method builds within that rule — it never weakens it, and it never
   * reopens the period to get around it.
   */
  postPriorPeriodAdjustment(
    input: PriorPeriodAdjustmentInput,
    founderId: string,
  ): Promise<PriorPeriodAdjustmentResult>;
}

export type { CloseRunStatus };

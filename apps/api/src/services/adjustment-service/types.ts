import type {
  AdjustmentItemType,
  AdjustmentSchedule,
  DeferredRevenueItem,
  PrepaidItem,
  Prisma,
} from '@prisma/client';
import type { JournalEntryWithLines } from '../journal-posting/types.js';

// ── Creating the two scheduled item types ────────────────────────────────

export interface CreatePrepaidItemInput {
  description: string;
  /** Decimal string, 2dp -- money never crosses this boundary as a float. */
  totalAmount: string;
  coverageStart: Date;
  coverageEnd: Date;
  /** How many equal periods the amount is released over (F-43). */
  periodCount: number;
  /** Which expense category the release lands in when each period elapses.
   * Caller-supplied because "what kind of expense is this" is a business
   * fact, not a system role -- the PREPAID side is resolved by role. */
  expenseAccountId: string;
  /** Which Money Location paid it. */
  moneyAccountId: string;
  /** Defaults to `coverageStart`. */
  entryDate?: Date;
  createdByFounderId: string;
}

export interface CreateDeferredRevenueItemInput {
  description: string;
  totalAmount: string;
  coverageStart: Date;
  coverageEnd: Date;
  /** How many equal periods the amount is recognized over (F-44). */
  periodCount: number;
  /** Which revenue category the recognition lands in. */
  revenueAccountId: string;
  /** Which Money Location received it. */
  moneyAccountId: string;
  clientId?: string;
  entryDate?: Date;
  createdByFounderId: string;
}

/** An item and the whole forward-looking plan created with it -- returned
 * together because a plan that was not written is the failure this
 * register exists to prevent, so the caller sees it or the call failed. */
export interface PrepaidItemWithSchedule {
  item: PrepaidItem;
  schedule: AdjustmentSchedule[];
  sourceEntry: JournalEntryWithLines;
}

export interface DeferredRevenueItemWithSchedule {
  item: DeferredRevenueItem;
  schedule: AdjustmentSchedule[];
  sourceEntry: JournalEntryWithLines;
}

// ── Firing one scheduled row ─────────────────────────────────────────────

export interface PostAdjustmentInput {
  scheduleId: string;
  createdByFounderId: string;
  /** Defaults to the row's own `periodEnd` -- an adjusting entry belongs to
   * the period it adjusts, not to the day someone got around to running
   * it. */
  entryDate?: Date;
}

export interface PostAdjustmentResult {
  schedule: AdjustmentSchedule;
  journalEntry: JournalEntryWithLines;
  /** True when this call found the row already POSTED and returned that
   * first entry unchanged instead of posting a second one (TR-JOB-01).
   * Never an error: a re-run is the normal, expected shape of a scheduled
   * job, and answering it with the entry that already exists is the whole
   * point of idempotency. */
  alreadyPosted: boolean;
}

// ── Proposals (TR-ADJ-01, FR-141, FR-135) ────────────────────────────────

/** The two accounts an adjusting entry would move, and by how much --
 * enough for a reviewer to see the entry before anything posts. */
export interface ProposedEntryLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  amount: Prisma.Decimal;
}

export interface AdjustmentProposal {
  scheduleId: string;
  itemType: AdjustmentItemType;
  itemId: string;
  /** The item's own description -- what the founder called it. */
  description: string;
  periodNumber: number;
  periodStart: Date;
  periodEnd: Date;
  amount: Prisma.Decimal;
  debit: ProposedEntryLine;
  credit: ProposedEntryLine;
  /**
   * FR-135: one plain-language sentence naming what would be WRONG about
   * this period's statements if this entry is not made. Not a description
   * of the entry -- a description of the misstatement it prevents, which
   * is the only thing that tells a non-accountant why to approve it.
   */
  explanation: string;
}

// ── Accruals (one-off adjusting entries, no schedule) ────────────────────

export interface RecordAccruedExpenseInput {
  description: string;
  amount: string;
  /** The expense category the cost belongs in. */
  expenseAccountId: string;
  /** The period end this accrual belongs to. Defaults to today. */
  entryDate?: Date;
  createdByFounderId: string;
}

export interface SettleAccruedExpenseInput {
  description: string;
  amount: string;
  moneyAccountId: string;
  entryDate?: Date;
  createdByFounderId: string;
}

export interface RecordAccruedRevenueInput {
  description: string;
  amount: string;
  /** The revenue category the earnings belong in. */
  revenueAccountId: string;
  entryDate?: Date;
  createdByFounderId: string;
}

export interface CollectAccruedRevenueInput {
  description: string;
  amount: string;
  moneyAccountId: string;
  entryDate?: Date;
  createdByFounderId: string;
}

// ── The service ──────────────────────────────────────────────────────────

/**
 * The Adjustment Engine (M14, FR-130..FR-136, AC-186). Adjusting entries
 * are what make a period's statements TRUTHFUL rather than merely
 * arithmetically balanced -- a trial balance can tie to the paisa while
 * saying an asset still exists that was consumed months ago.
 *
 * Four shapes of timing difference, from Document 1 §3.1/§3.2:
 *
 *   paid ahead        -> Prepaid Expense (asset), released to expense as
 *                        each period elapses (F-43);
 *   paid to us ahead  -> Unearned Revenue (liability), recognized into
 *                        revenue as each period is delivered (F-44);
 *   owed, not paid    -> Accrued Liability, recognized once at period end
 *                        and settled later;
 *   earned, not billed-> Accrued Revenue (asset), same shape, mirrored.
 *
 * The first two are SCHEDULED -- their plan is written up front and fires
 * period by period. The last two are not: there is nothing to schedule,
 * because they are recognized once and settled once, at times nobody knows
 * in advance.
 *
 * LOAN_INTEREST is a third AdjustmentItemType this service deliberately
 * does not produce or fire -- the loan register owns its own schedule
 * generation. `proposeAdjustments` also leaves those rows out, so the two
 * modules never disagree about who is proposing what.
 *
 * Nothing here posts on its own. `proposeAdjustments` computes what is due
 * and says what would be misstated without it; `postAdjustment` is the
 * separate, deliberate act of accepting one (TR-ADJ-01: "Nothing posts
 * without review").
 */
export interface AdjustmentService {
  /** Atomic: posts the entry that creates the prepaid asset (debit Prepaid
   * Expense, credit money location), creates the PrepaidItem row, and
   * writes its whole release schedule -- all three or none. */
  createPrepaidItem(input: CreatePrepaidItemInput): Promise<PrepaidItemWithSchedule>;
  /** Atomic mirror of createPrepaidItem: debit money location, credit
   * Unearned Revenue, plus the recognition schedule (AC-092). */
  createDeferredRevenueItem(
    input: CreateDeferredRevenueItemInput,
  ): Promise<DeferredRevenueItemWithSchedule>;

  /** The release plan for an existing PrepaidItem (F-43). Writes the rows
   * if they do not exist yet and returns the existing plan untouched if
   * they do -- generation is idempotent for the same reason posting is. */
  generatePrepaidSchedule(item: PrepaidItem): Promise<AdjustmentSchedule[]>;
  /** The recognition plan for an existing DeferredRevenueItem (F-44). */
  generateDeferredSchedule(item: DeferredRevenueItem): Promise<AdjustmentSchedule[]>;

  /**
   * Fires exactly one scheduled row: posts its adjusting entry
   * (`isAdjusting: true`) and links the row to it, atomically.
   *
   * Idempotent (TR-JOB-01). A row that already carries a `journalEntryId`
   * never posts a second time -- the call returns that first entry with
   * `alreadyPosted: true`.
   */
  postAdjustment(input: PostAdjustmentInput): Promise<PostAdjustmentResult>;

  /** Cancel a scheduled row before it posts (e.g. a cancelled contract).
   * Never a delete -- the plan stays auditable. */
  skipAdjustment(scheduleId: string): Promise<AdjustmentSchedule>;

  /**
   * TR-ADJ-01 / FR-141: every adjustment DUE in a period, with its computed
   * amount, the entry it would produce, and one plain sentence about what
   * would be wrong about the period's statements without it (FR-135).
   * Reads only -- nothing posts.
   */
  proposeAdjustments(periodStart: Date, periodEnd: Date): Promise<AdjustmentProposal[]>;

  // ── The unscheduled pair ───────────────────────────────────────────────

  /** "I owe it but haven't paid" (period end): debit the expense category,
   * credit Accrued Liability. An adjusting entry. */
  recordAccruedExpense(input: RecordAccruedExpenseInput): Promise<JournalEntryWithLines>;
  /** "I paid an accrued amount": debit Accrued Liability, credit the money
   * location. NOT an adjusting entry -- it is an ordinary settlement, and
   * it is what takes the pair to zero. */
  settleAccruedExpense(input: SettleAccruedExpenseInput): Promise<JournalEntryWithLines>;
  /** "I earned it but haven't billed yet" (period end): debit Accrued
   * Revenue, credit the revenue category. An adjusting entry. */
  recordAccruedRevenue(input: RecordAccruedRevenueInput): Promise<JournalEntryWithLines>;
  /** The customer pays what was accrued: debit the money location, credit
   * Accrued Revenue. The mirror of settleAccruedExpense, and equally not
   * an adjusting entry. */
  collectAccruedRevenue(input: CollectAccruedRevenueInput): Promise<JournalEntryWithLines>;

  // ── Reads ──────────────────────────────────────────────────────────────

  listPrepaidItems(filter?: { includeArchived?: boolean }): Promise<PrepaidItem[]>;
  listDeferredRevenueItems(filter?: {
    includeArchived?: boolean;
    clientId?: string;
  }): Promise<DeferredRevenueItem[]>;
  /** The whole plan for one item, in period order. */
  listSchedule(itemType: AdjustmentItemType, itemId: string): Promise<AdjustmentSchedule[]>;
}

import type { JournalEntryType, Prisma } from '@prisma/client';
import type { JournalEntryWithLines } from '../../repositories/journal-repository/types.js';
import type { JournalWriteContext } from '../../repositories/journal-unit-of-work/types.js';

export type { JournalEntryWithLines };

/** One line of a journal entry, as supplied by a caller — before the id,
 * timestamps, and DB-trigger-assigned fields exist. Exactly one of
 * debit/credit should be positive; the other is treated as zero. */
export interface JournalLineInput {
  accountId: string;
  debit?: Prisma.Decimal | string | number;
  credit?: Prisma.Decimal | string | number;
  /** Set when this line touches a Money Location (Architecture §2.2). */
  moneyAccountId?: string;
  /** Set on founder-equity lines for dimension/reporting purposes. */
  founderId?: string;
}

export interface PostJournalEntryInput {
  entryType: JournalEntryType;
  /** Business-effective date; defaults to now. Server-assigned
   * server_created_at (AT-07) is never influenced by this. */
  entryDate?: Date;
  createdByFounderId: string;
  /** Mandatory in practice for FORMAL_EQUITY_ADJUSTMENT (Architecture
   * EQ-01), and for MANUAL_JOURNAL by its own service's request schema —
   * not enforced as a TypeScript-required field here because the Equity
   * Engine and Manual Journal Entry Service, not this generic gateway, own
   * those entry-type-specific rules (Development Specification "never
   * duplicate financial logic" — one place decides when a reason is
   * mandatory). */
  reason?: string;
  reversalOfEntryId?: string;
  sourceEntryId?: string;
  /** Provenance (FR-46) — the action that produced this entry, e.g.
   * `sourceType: 'INVOICE'`, `sourceId: invoice.id`. Every accrual
   * posting sets both; older callers that predate the columns leave them
   * undefined and store NULL, exactly as they already did. */
  sourceType?: string;
  sourceId?: string;
  /** Marks this as an ADJUSTING entry (AC-186, TR-ADJ-02) — a prepaid
   * release, deferred-revenue recognition, or an accrual. Set by the
   * Adjustment Engine; this gateway itself has no opinion about which
   * entries are adjusting, exactly as it has none about which entry types
   * require a `reason`. Trigger 10 is the consumer: the flag is what lets
   * an adjusting entry land in a CLOSING period. */
  isAdjusting?: boolean;
  /** Marks this as one of the four CLOSING entries (AC-184, FR-142) — the
   * steps that zero the temporary accounts into equity through Income
   * Summary. Set by the Close Engine, and by nothing else; this gateway
   * has no opinion about which entries are closing, exactly as it has none
   * about `isAdjusting`. Trigger 10 is the consumer: the flag is what lets
   * a closing entry land in a CLOSING period, where ordinary business
   * postings are already shut out. */
  isClosing?: boolean;
  lines: JournalLineInput[];
}

export interface ReverseJournalEntryInput {
  originalEntryId: string;
  createdByFounderId: string;
  reason?: string;
  entryDate?: Date;
  /** Provenance for the reversal itself (FR-46, TR-TXN-04). Period Close's
   * `reopenPeriod` is the first caller: reversing a close means posting
   * several reversals that must be recognisable afterwards as ONE linked
   * set belonging to one close run (TR-CLO-02), which a shared
   * sourceType/sourceId gives and a per-entry `reason` string does not.
   *
   * `isAdjusting`/`isClosing` are deliberately NOT settable here — a
   * reversal INHERITS them from the entry it reverses (see
   * `reverseWithinTransaction`), because the reversal of a closing entry
   * is itself a closing entry and no caller should be able to say
   * otherwise. */
  sourceType?: string;
  sourceId?: string;
}

export interface ReversalResult {
  reversalOfOriginal: JournalEntryWithLines;
  /** Set only when the original entry had a linked Profit/Loss Allocation
   * sweep (Architecture §7.3, BR-26) — both reversals are always posted in
   * the same database transaction; this field is never populated by a
   * separate, later call. */
  reversalOfAllocation?: JournalEntryWithLines;
}

/**
 * The single gateway to journal_entries/journal_lines (Development
 * Specification §2.1: "the only code path allowed to construct journal
 * entries"). No other module may write to these tables directly.
 */
export interface JournalPostingService {
  post(input: PostJournalEntryInput): Promise<JournalEntryWithLines>;
  reverse(input: ReverseJournalEntryInput): Promise<ReversalResult>;
  /**
   * For a caller that must combine a journal post with another write in
   * the SAME atomic database transaction — `reverse()` above uses this
   * internally (original + linked allocation reversal, BR-26); Client Due
   * Service's Receipt recording (founder decision 2026-07-23: "one action
   * must create the receipt, post the journal, link journal_entry_id...
   * do not split these into separate workflows") is the first
   * cross-module caller. The caller owns opening the transaction (via
   * whatever unit of work its own composed write needs) and owns its own
   * post-commit event publishing — this method only ever inserts data,
   * exactly like `post()`'s own internal `postWithinTransaction` step,
   * never publishes anything itself.
   */
  postWithinTransaction(
    ctx: JournalWriteContext,
    input: PostJournalEntryInput,
  ): Promise<JournalEntryWithLines>;
  /**
   * Same reasoning as `postWithinTransaction` above, for a caller that
   * must combine a reversal with another write in the SAME atomic
   * transaction. `reverse()` uses this internally for its own composed
   * write (original + linked allocation reversal, BR-26); Reconciliation
   * Service's `acceptCorrection`/`resolveDuplicate` (Security & Integrity
   * Audit, 2026-08-11 — the reversal, the replacement posting, and the
   * ReconciliationMatch row update must all commit or roll back together,
   * not as three independent transactions) are the first cross-module
   * caller. Never publishes anything itself, exactly like
   * `postWithinTransaction`.
   */
  reverseWithinTransaction(
    ctx: JournalWriteContext,
    input: ReverseJournalEntryInput,
  ): Promise<ReversalResult>;
}

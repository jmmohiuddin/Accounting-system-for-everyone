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
   * EQ-01) — not enforced as a TypeScript-required field here because the
   * Equity Engine, not this generic gateway, owns that entry-type-specific
   * rule (Development Specification "never duplicate financial logic" —
   * one place decides when a reason is mandatory). */
  reason?: string;
  reversalOfEntryId?: string;
  sourceEntryId?: string;
  lines: JournalLineInput[];
}

export interface ReverseJournalEntryInput {
  originalEntryId: string;
  createdByFounderId: string;
  reason?: string;
  entryDate?: Date;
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

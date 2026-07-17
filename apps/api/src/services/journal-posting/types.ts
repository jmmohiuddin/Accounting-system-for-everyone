import type { JournalEntryType, Prisma } from '@prisma/client';
import type { JournalEntryWithLines } from '../../repositories/journal-repository/types.js';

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
}

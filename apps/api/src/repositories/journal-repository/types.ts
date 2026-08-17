import type { JournalEntry, JournalEntryType, JournalLine } from '@prisma/client';

/** A journal entry joined with its lines -- the shape every read from this
 * repository returns once lines exist. Canonically defined here (a
 * persistence-shaped type: an entry-plus-its-lines join, not a business
 * concept) and re-exported from journal-posting/types.ts for every
 * existing Service Layer import site -- Services depending on a
 * Repository Layer type is the expected direction; a repository
 * depending on a Service Layer type would be backwards. */
export type JournalEntryWithLines = JournalEntry & {
  lines: JournalLine[];
  /** The reversing entry, when one exists. A back-relation — the foreign key
   * lives on the OTHER row — so it is only present because the repository
   * includes it. Null on an entry that has never been corrected. */
  reversedByEntry?: { id: string } | null;
};

export interface JournalEntryCreateData {
  id: string;
  entryType: JournalEntryType;
  entryDate: Date;
  createdByFounderId: string;
  reason?: string;
  reversalOfEntryId?: string;
  sourceEntryId?: string;
  /** An ADJUSTING entry (AC-186, TR-ADJ-02) -- a prepaid release,
   * deferred-revenue recognition, or an accrual. Omitted means the column
   * default (false), so no existing caller's behaviour changes. Trigger 10
   * reads this column: it is what lets an adjusting entry land in a
   * CLOSING period, where ordinary postings are already shut out. */
  isAdjusting?: boolean;
  /** One of the four CLOSING entries (AC-184, FR-142). Same shape and same
   * reason as isAdjusting above: Trigger 10 reads it, and it is what lets a
   * closing entry land in a CLOSING period. */
  isClosing?: boolean;
  /** FR-46, "every entry states its origin" -- the producing register and
   * the row inside it (e.g. `'adjustment-schedule'` plus the
   * AdjustmentSchedule row that fired). */
  sourceType?: string;
  sourceId?: string;
}

export interface JournalQueryFilters {
  entryType?: JournalEntryType;
  founderId?: string;
  accountId?: string;
  moneyAccountId?: string;
  dateFrom?: Date;
  dateTo?: Date;
}

export interface JournalPaginationOptions {
  limit?: number;
  cursor?: string;
}

export interface JournalPage {
  entries: JournalEntryWithLines[];
  nextCursor: string | null;
}

/**
 * Persistence for the Journal Entry aggregate (Architecture §2.3, §7). No
 * rule about what makes an entry valid (balance, equity eligibility, cash
 * sufficiency) lives here -- those stay exclusively in the database
 * triggers; this repository only reads and writes rows exactly as told.
 *
 * `create` returns the bare entry (no `lines` -- mirrors the pre-extraction
 * `tx.journalEntry.create()` call it replaces, which never included
 * `lines` either since none exist yet at that point in posting).
 */
export interface JournalRepository {
  create(data: JournalEntryCreateData): Promise<JournalEntry>;
  findById(id: string): Promise<JournalEntryWithLines | null>;
  findByReferenceNumber(referenceNumber: string): Promise<JournalEntryWithLines | null>;
  /** The Profit/Loss Allocation sweep entry a given entry produced, if any
   * (Architecture §7.3) -- at most one row, enforced by sourceEntryId's
   * unique constraint. */
  findFirstBySourceEntryId(sourceEntryId: string): Promise<JournalEntryWithLines | null>;
  /** Every entry one action produced, by the shared provenance key
   * (FR-46, TR-TXN-04) -- oldest first, so a caller replaying or reversing
   * a multi-entry action sees it in the order it was posted. Period Close
   * is the first user: reopening a period has to find the four closing
   * entries of one close run and reverse them as a linked set (TR-CLO-02),
   * and `sourceEntryId` cannot express that -- it is one-to-one and already
   * means "the Profit/Loss Allocation sweep this entry caused". */
  findManyBySource(sourceType: string, sourceId: string): Promise<JournalEntryWithLines[]>;
  findMany(
    filters?: JournalQueryFilters,
    pagination?: JournalPaginationOptions,
  ): Promise<JournalPage>;
}

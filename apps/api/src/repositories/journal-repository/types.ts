import type { JournalEntry, JournalEntryType, JournalLine } from '@prisma/client';

/** A journal entry joined with its lines -- the shape every read from this
 * repository returns once lines exist. Canonically defined here (a
 * persistence-shaped type: an entry-plus-its-lines join, not a business
 * concept) and re-exported from journal-posting/types.ts for every
 * existing Service Layer import site -- Services depending on a
 * Repository Layer type is the expected direction; a repository
 * depending on a Service Layer type would be backwards. */
export type JournalEntryWithLines = JournalEntry & { lines: JournalLine[] };

export interface JournalEntryCreateData {
  id: string;
  entryType: JournalEntryType;
  entryDate: Date;
  createdByFounderId: string;
  reason?: string;
  reversalOfEntryId?: string;
  sourceEntryId?: string;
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
  findMany(
    filters?: JournalQueryFilters,
    pagination?: JournalPaginationOptions,
  ): Promise<JournalPage>;
}

import type { JournalEntryType } from '@prisma/client';
import type { JournalEntryWithLines } from '../journal-posting/types.js';

export interface JournalQueryFilters {
  entryType?: JournalEntryType;
  /** Matches created_by_founder_id OR any line tagged with this founder. */
  founderId?: string;
  accountId?: string;
  moneyAccountId?: string;
  dateFrom?: Date;
  dateTo?: Date;
}

export interface PaginationOptions {
  limit?: number;
  /** Entry id to start strictly after, ordered by entryDate desc then id
   * desc — stable pagination even as new entries post between pages. */
  cursor?: string;
}

export interface JournalQueryPage {
  entries: JournalEntryWithLines[];
  nextCursor: string | null;
}

/**
 * Read-only. Every list/search screen (Timeline, Reports, "Trace" from
 * Architecture AT-05) reads through this — never queries journal_entries
 * directly from a route handler.
 */
export interface JournalQueryService {
  getById(id: string): Promise<JournalEntryWithLines>;
  getByReferenceNumber(referenceNumber: string): Promise<JournalEntryWithLines>;
  list(filters?: JournalQueryFilters, pagination?: PaginationOptions): Promise<JournalQueryPage>;
}

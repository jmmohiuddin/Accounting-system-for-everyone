import type { JournalEntryType, Prisma } from '@prisma/client';
import type { PaginationOptions } from '../journal-query-service/types.js';

export interface TimelineEntry {
  id: string;
  referenceNumber: string;
  entryType: JournalEntryType;
  date: Date;
  /** Plain founder language (Architecture UX-02) — never "debit"/"credit". */
  description: string;
  /** Signed: positive for money coming toward the company/founder,
   * negative for money leaving. Null for the rare entry with no
   * money-location-tagged line at all. */
  amount: Prisma.Decimal | null;
  founderId: string | null;
  /** The reversal this entry undoes, if it's a REVERSAL (TL-06: shown as
   * its own honest entry, never a silent rewrite). */
  reversalOfEntryId: string | null;
}

export interface TimelineFilters {
  founderId?: string;
  entryType?: JournalEntryType;
  moneyAccountId?: string;
  dateFrom?: Date;
  dateTo?: Date;
}

export interface TimelinePage {
  items: TimelineEntry[];
  nextCursor: string | null;
}

/**
 * A live rendering of the ledger, never a second data store (TL-01). Reads
 * exclusively through Journal Query Service. Automatic Profit/Loss
 * Allocation sweep entries are suppressed from the default feed (TL-08) —
 * they still exist in the ledger and remain fully traceable via
 * getById()/Trace, just never shown as their own standalone Timeline row.
 */
export interface TimelineService {
  getFeed(filters?: TimelineFilters, pagination?: PaginationOptions): Promise<TimelinePage>;
}

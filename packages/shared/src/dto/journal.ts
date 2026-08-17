import type { IsoDateString, MoneyString } from '../common.js';
import type { JournalEntryType } from '../enums.js';

export interface JournalLineDto {
  id: string;
  accountId: string;
  debit: MoneyString;
  credit: MoneyString;
  moneyAccountId: string | null;
  founderId: string | null;
}

export interface JournalEntryDto {
  id: string;
  referenceNumber: string;
  entryType: JournalEntryType;
  entryDate: IsoDateString;
  serverCreatedAt: IsoDateString;
  createdByFounderId: string;
  reason: string | null;
  reversalOfEntryId: string | null;
  sourceEntryId: string | null;
  /**
   * What this entry was recorded FROM — the business action behind it, as
   * an open-ended pair rather than a dozen nullable foreign keys.
   * `sourceType` is a producer name ('RECEIPT', 'INVOICE', 'OFFICE_EXPENSE'
   * …) and `sourceId` that producer's row id.
   *
   * FR-46 ("every entry states its origin") is unsatisfiable without these:
   * both are on the model and were simply never mapped, so an entry's page
   * could show no origin at all.
   */
  sourceType: string | null;
  sourceId: string | null;
  /**
   * The correction that reverses this entry, once one exists.
   *
   * The database link points the other way — the reversing row carries
   * `reversalOfEntryId` — so without this an entry can never show that it
   * was corrected, and the cross-link works from one side only. Null means
   * this entry has not been corrected.
   */
  reversedByEntryId: string | null;
  lines: JournalLineDto[];
}

export interface ReversalResultDto {
  reversalOfOriginal: JournalEntryDto;
  reversalOfAllocation: JournalEntryDto | null;
}

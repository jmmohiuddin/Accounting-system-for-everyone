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
  lines: JournalLineDto[];
}

export interface ReversalResultDto {
  reversalOfOriginal: JournalEntryDto;
  reversalOfAllocation: JournalEntryDto | null;
}

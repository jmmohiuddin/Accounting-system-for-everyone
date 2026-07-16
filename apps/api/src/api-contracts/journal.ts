import type { JournalEntryType } from '@prisma/client';
import type { JournalEntryWithLines } from '../services/journal-posting/types.js';
import { toIsoString, toMoneyString } from './common.js';

export interface JournalLineDto {
  id: string;
  accountId: string;
  debit: string;
  credit: string;
  moneyAccountId: string | null;
  founderId: string | null;
}

export interface JournalEntryDto {
  id: string;
  referenceNumber: string;
  entryType: JournalEntryType;
  entryDate: string;
  serverCreatedAt: string;
  createdByFounderId: string;
  reason: string | null;
  reversalOfEntryId: string | null;
  sourceEntryId: string | null;
  lines: JournalLineDto[];
}

export function toJournalLineDto(line: JournalEntryWithLines['lines'][number]): JournalLineDto {
  return {
    id: line.id,
    accountId: line.accountId,
    debit: toMoneyString(line.debit),
    credit: toMoneyString(line.credit),
    moneyAccountId: line.moneyAccountId,
    founderId: line.founderId,
  };
}

export function toJournalEntryDto(entry: JournalEntryWithLines): JournalEntryDto {
  return {
    id: entry.id,
    referenceNumber: entry.referenceNumber,
    entryType: entry.entryType,
    entryDate: toIsoString(entry.entryDate),
    serverCreatedAt: toIsoString(entry.serverCreatedAt),
    createdByFounderId: entry.createdByFounderId,
    reason: entry.reason,
    reversalOfEntryId: entry.reversalOfEntryId,
    sourceEntryId: entry.sourceEntryId,
    lines: entry.lines.map(toJournalLineDto),
  };
}

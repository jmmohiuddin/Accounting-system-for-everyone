import type { JournalEntryDto, JournalLineDto, ReversalResultDto } from '@nfos/shared';
import type { JournalEntryWithLines, ReversalResult } from '../services/journal-posting/types.js';
import { toIsoString, toMoneyString } from './common.js';

export type { JournalEntryDto, JournalLineDto, ReversalResultDto };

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
    sourceType: entry.sourceType,
    sourceId: entry.sourceId,
    // `?? null` rather than `?.id ?? null` alone: the relation is only
    // present when the caller's query included it, and an entry that was
    // never corrected and an entry whose reversal was not loaded must not be
    // told apart by the DTO — both read "no correction on record here".
    reversedByEntryId: entry.reversedByEntry?.id ?? null,
    lines: entry.lines.map(toJournalLineDto),
  };
}

export function toReversalResultDto(result: ReversalResult): ReversalResultDto {
  return {
    reversalOfOriginal: toJournalEntryDto(result.reversalOfOriginal),
    reversalOfAllocation: result.reversalOfAllocation
      ? toJournalEntryDto(result.reversalOfAllocation)
      : null,
  };
}

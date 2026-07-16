import type { JournalEntryType } from '@prisma/client';
import type { TimelineEntry } from '../services/timeline-service/types.js';
import { toIsoString } from './common.js';

export interface TimelineEntryDto {
  id: string;
  referenceNumber: string;
  entryType: JournalEntryType;
  date: string;
  description: string;
  /** Nullable, mirroring TimelineEntry.amount (Architecture TL-03) — not
   * every entry has a single meaningful headline figure. Money fields are
   * always fixed 2dp strings when present, per Architecture §31; `null`
   * here means "no figure," never "figure is zero." */
  amount: string | null;
  founderId: string | null;
  reversalOfEntryId: string | null;
}

export function toTimelineEntryDto(entry: TimelineEntry): TimelineEntryDto {
  return {
    id: entry.id,
    referenceNumber: entry.referenceNumber,
    entryType: entry.entryType,
    date: toIsoString(entry.date),
    description: entry.description,
    amount: entry.amount ? entry.amount.toFixed(2) : null,
    founderId: entry.founderId,
    reversalOfEntryId: entry.reversalOfEntryId,
  };
}

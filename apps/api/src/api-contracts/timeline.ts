import type { TimelineEntryDto } from '@nfos/shared';
import type { TimelineEntry } from '../services/timeline-service/types.js';
import { toIsoString } from './common.js';

export type { TimelineEntryDto };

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

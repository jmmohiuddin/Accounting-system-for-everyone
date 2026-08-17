import type { EntryExplanationDto } from '@nfos/shared';
import { request } from '../http.js';

/**
 * What a posted entry did, in plain language (FR-32, FR-33, FR-182).
 *
 * Takes only the entry's id, and that is the point: the backend generates
 * the confirmation from the stored entry, never from the form that
 * created it, so this client cannot pass along a figure the ledger never
 * saw (PRD §23.1, TR-TXN-03).
 */
export function getEntryExplanation(id: string): Promise<EntryExplanationDto> {
  return request<EntryExplanationDto>(`/journal/${id}/explanation`);
}

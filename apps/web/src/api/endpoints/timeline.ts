import type { JournalEntryType, PaginatedResponseDto, TimelineEntryDto } from '@nfos/shared';
import { request } from '../http.js';
import type { CursorPaginationParams } from '../pagination.js';

export interface TimelineFilters extends CursorPaginationParams {
  founderId?: string;
  entryType?: JournalEntryType;
  moneyAccountId?: string;
  dateFrom?: string;
  dateTo?: string;
  /** Lets this interface satisfy `request()`'s query-param constraint
   * without loosening it — every field above is already one of these
   * value types. */
  [key: string]: string | number | boolean | undefined;
}

export function getTimeline(
  filters: TimelineFilters = {},
): Promise<PaginatedResponseDto<TimelineEntryDto>> {
  return request<PaginatedResponseDto<TimelineEntryDto>>('/timeline', { query: filters });
}

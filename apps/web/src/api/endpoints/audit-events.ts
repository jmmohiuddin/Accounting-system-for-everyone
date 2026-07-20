import type { AuditEventDto, PaginatedResponseDto } from '@nfos/shared';
import { request } from '../http.js';
import type { CursorPaginationParams } from '../pagination.js';

export interface AuditEventListFilters extends CursorPaginationParams {
  entityType?: string;
  entityId?: string;
  eventType?: string;
  founderId?: string;
  [key: string]: string | number | boolean | undefined;
}

export function listAuditEvents(
  filters: AuditEventListFilters = {},
): Promise<PaginatedResponseDto<AuditEventDto>> {
  return request<PaginatedResponseDto<AuditEventDto>>('/audit-events', { query: filters });
}

export function getAuditEvent(id: string): Promise<AuditEventDto> {
  return request<AuditEventDto>(`/audit-events/${id}`);
}

/** Trace (Architecture §22 AT-05) — every audit event recorded for one
 * entity, any entityType (journal-entry, money-account, tag, founder). */
export function traceEntity(entityType: string, entityId: string): Promise<AuditEventDto[]> {
  return request<AuditEventDto[]>(
    `/audit-events/trace/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}`,
  );
}

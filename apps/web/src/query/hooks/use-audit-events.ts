import { useQuery } from '@tanstack/react-query';
import { auditEventsApi } from '@/api';
import type { AuditEventListFilters } from '@/api/endpoints/audit-events.js';
import { queryKeys } from '../keys.js';

export function useAuditEvents(filters: AuditEventListFilters = {}) {
  return useQuery({
    queryKey: queryKeys.auditEvents.list(filters),
    queryFn: () => auditEventsApi.listAuditEvents(filters),
  });
}

export function useAuditEvent(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.auditEvents.detail(id ?? ''),
    queryFn: () => auditEventsApi.getAuditEvent(id!),
    enabled: Boolean(id),
  });
}

/** Trace (Architecture §22 AT-05) for one entity — any entityType. */
export function useEntityAuditTrail(entityType: string, entityId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.auditEvents.trace(entityType, entityId ?? ''),
    queryFn: () => auditEventsApi.traceEntity(entityType, entityId!),
    enabled: Boolean(entityId),
  });
}

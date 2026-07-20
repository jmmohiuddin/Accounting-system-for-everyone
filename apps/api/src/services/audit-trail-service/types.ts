import type { AuditEvent } from '@prisma/client';
import type {
  AuditEventListFilters,
  AuditEventPage,
  AuditEventPaginationOptions,
} from '../../repositories/audit-event-repository/types.js';

export interface RecordAuditEventInput {
  eventType: string;
  entityType: string | null;
  entityId: string | null;
  founderId: string | null;
  payload: unknown;
  /** ISO 8601 — copied verbatim from the source DomainEvent's own
   * server-assigned `occurredAt` (AT-07); this service never computes a
   * timestamp itself. */
  occurredAt: string;
  requestId: string | null;
  correlationId: string | null;
}

/**
 * Owns the hash-chain RULE (Architecture §22 AT-02, founder decision
 * 2026-07-20): computing `sequence`/`prevHash`/`hash` and appending
 * atomically. Deliberately knows nothing about WHICH domain events get
 * chained or how to extract entityType/entityId/founderId from one — that
 * mapping lives in events/audit-chain.subscriber.ts, the same "mapping
 * lives at the call site, not the service" split already established by
 * derived-events.subscriber.ts for dashboard/timeline invalidation. This
 * keeps the service generic and independently testable against the hash
 * chain's own correctness, not tangled up with the Event Platform's
 * catalog.
 */
export interface AuditTrailService {
  record(input: RecordAuditEventInput): Promise<AuditEvent>;
  list(
    filters?: AuditEventListFilters,
    pagination?: AuditEventPaginationOptions,
  ): Promise<AuditEventPage>;
  getById(id: string): Promise<AuditEvent>;
  listForEntity(entityType: string, entityId: string): Promise<AuditEvent[]>;
}

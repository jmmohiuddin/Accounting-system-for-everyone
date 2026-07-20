import type { AuditEvent } from '@prisma/client';

export interface AuditEventCreateData {
  id: string;
  sequence: bigint;
  eventType: string;
  entityType: string | null;
  entityId: string | null;
  founderId: string | null;
  payload: unknown;
  occurredAt: Date;
  requestId: string | null;
  correlationId: string | null;
  prevHash: string | null;
  hash: string;
}

export interface AuditEventListFilters {
  entityType?: string;
  entityId?: string;
  eventType?: string;
  founderId?: string;
}

export interface AuditEventPaginationOptions {
  limit?: number;
  cursor?: string;
}

export interface AuditEventPage {
  events: AuditEvent[];
  nextCursor: string | null;
}

/**
 * Persistence for the Audit Trail's append-only log (Architecture §22).
 * No hash-chain RULE lives here — computing `sequence`/`prevHash`/`hash`
 * is Audit Trail Service's job (lib/audit-hash.ts); this repository only
 * reads and writes rows exactly as told, same division of responsibility
 * as every other repository in this layer.
 */
export interface AuditEventRepository {
  /** The current chain tip, or null if the chain has never been written
   * to. Read inside the same SERIALIZABLE transaction as `create` via
   * AuditChainUnitOfWork — never called standalone for a write decision. */
  findLatest(): Promise<AuditEvent | null>;
  create(data: AuditEventCreateData): Promise<AuditEvent>;
  findMany(
    filters?: AuditEventListFilters,
    pagination?: AuditEventPaginationOptions,
  ): Promise<AuditEventPage>;
  findById(id: string): Promise<AuditEvent | null>;
  /** Full, unpaginated, sequence-ordered scan — for verification only
   * (`verify:audit-trail`), never a request-serving read path. */
  findAllOrderedBySequence(): Promise<AuditEvent[]>;
  count(): Promise<number>;
}

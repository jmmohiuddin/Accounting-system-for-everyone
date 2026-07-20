import type { AuditEvent } from '@prisma/client';
import type { AuditEventDto } from '@nfos/shared';
import { toIsoString } from './common.js';

export type { AuditEventDto };

export function toAuditEventDto(event: AuditEvent): AuditEventDto {
  return {
    id: event.id,
    sequence: event.sequence.toString(),
    eventType: event.eventType,
    entityType: event.entityType,
    entityId: event.entityId,
    founderId: event.founderId,
    payload: event.payload,
    occurredAt: toIsoString(event.occurredAt),
    requestId: event.requestId,
    correlationId: event.correlationId,
    prevHash: event.prevHash,
    hash: event.hash,
  };
}

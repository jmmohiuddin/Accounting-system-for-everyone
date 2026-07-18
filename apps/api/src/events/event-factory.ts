import { generateId } from '../lib/id.js';
import { currentRequestContext } from '../lib/request-context.js';
import type { EventPayloadMap, EventType, NfosEvent } from './catalog.js';

/**
 * The one way a domain event is ever constructed. Stamps the envelope:
 * UUIDv7 event id, server time, and the request/correlation ids of
 * whatever API request is ambiently in flight (nulls outside a request —
 * CLI, startup, tests — never fabricated ids).
 */
export function createEvent<T extends EventType>(
  eventType: T,
  payload: EventPayloadMap[T],
  metadata: Record<string, unknown> = {},
): NfosEvent<T> {
  const context = currentRequestContext();
  return {
    eventId: generateId(),
    eventType,
    occurredAt: new Date().toISOString(),
    requestId: context?.requestId ?? null,
    correlationId: context?.correlationId ?? null,
    payload,
    metadata,
  } as NfosEvent<T>;
}

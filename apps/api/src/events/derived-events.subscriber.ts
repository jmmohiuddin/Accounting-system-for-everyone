import type { EventBus, Subscription } from './event-bus.js';
import { createEvent } from './event-factory.js';

/**
 * Fans primary domain events out into DERIVED notification events
 * (`dashboard.changed`, `timeline.changed`) — pure event-to-event routing,
 * running as an ordinary bus subscriber.
 *
 * Why a subscriber and not the services: "posting an entry changes the
 * dashboard" is a fact about what the dashboard SHOWS, not about the
 * ledger. Keeping that mapping here means a future dashboard change (say,
 * it starts caring about fiscal-period locks) edits this one file, not the
 * Journal Posting Service. Services stay ignorant of who watches them —
 * exactly the Phase 1D layering rule.
 *
 * Derived events copy the SOURCE event's correlation/request ids by
 * construction (createEvent reads the ambient context of the request that
 * caused the primary event when still inside its async chain; if delivery
 * has left that chain, the source event's ids are carried explicitly via
 * metadata below), so a client can trace a dashboard refresh signal back
 * to the exact API call that caused it.
 */

const DASHBOARD_AND_TIMELINE_SOURCES = [
  'journal.posted',
  'journal.reversed',
  'money-account.created',
  'money-account.archived',
  'money-account.renamed',
] as const;

export function registerDerivedEventsSubscriber(bus: EventBus): Subscription[] {
  return DASHBOARD_AND_TIMELINE_SOURCES.map((sourceType) =>
    bus.subscribe(sourceType, (event) => {
      const carry = {
        sourceEventId: event.eventId,
        sourceRequestId: event.requestId,
        sourceCorrelationId: event.correlationId,
      };
      bus.publish({
        ...createEvent('dashboard.changed', { cause: event.eventType }, carry),
        requestId: event.requestId,
        correlationId: event.correlationId,
      });
      bus.publish({
        ...createEvent('timeline.changed', { cause: event.eventType }, carry),
        requestId: event.requestId,
        correlationId: event.correlationId,
      });
    }),
  );
}

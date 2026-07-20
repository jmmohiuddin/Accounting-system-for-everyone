import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import type { Subscription } from '../events/event-bus.js';
import { eventBus } from '../events/event-bus.js';
import { registerDerivedEventsSubscriber } from '../events/derived-events.subscriber.js';
import { registerAuditChainSubscriber } from '../events/audit-chain.subscriber.js';

/**
 * Wires the Event Platform's subscribers to this app instance:
 *
 *  1. The derived-events subscriber (journal/money-account events fan out
 *     into dashboard.changed / timeline.changed).
 *  2. The audit-chain subscriber (Architecture §22 AT-01/AT-02) — every
 *     audited action gets appended to the hash-chained `audit_events`
 *     table. The exact "audit streams later" subscriber this plugin's own
 *     comment already anticipated.
 *  3. The WebSocket transport: a wildcard subscriber that broadcasts every
 *     domain event to both founders' connected sessions. WebSocket is ONE
 *     subscriber among potential many (email, push, webhooks) — services
 *     know none of them exist.
 *
 * Broadcast-only, best-effort, never a source of truth: the message is the
 * event ENVELOPE (ids + minimal payload); clients react by re-fetching
 * through the REST API (Development Specification §2.4).
 *
 * Every subscription is released on app close — the bus is process-wide,
 * app instances (tests build many) must not leak handlers onto it.
 */
export default fp(async function eventPlatformPlugin(app: FastifyInstance) {
  const subscriptions: Subscription[] = [];

  subscriptions.push(...registerDerivedEventsSubscriber(eventBus));
  subscriptions.push(registerAuditChainSubscriber(eventBus));

  subscriptions.push(
    eventBus.subscribe('*', (event) => {
      app.realtime.broadcast({ type: event.eventType, payload: event });
    }),
  );

  app.addHook('onClose', async () => {
    for (const subscription of subscriptions) {
      subscription.unsubscribe();
    }
  });
});

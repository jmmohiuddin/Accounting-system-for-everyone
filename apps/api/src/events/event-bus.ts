import type { EventType, NfosEvent } from './catalog.js';

/**
 * The internal Event Bus (Phase 1D Event Platform).
 *
 * Services publish; subscribers (WebSocket today; email, push, webhooks,
 * audit streams, a broker later) consume. Neither side knows the other
 * exists — a new transport is a new `subscribe()` call, never a service
 * change.
 *
 * Delivery contract — deliberately BEST EFFORT (founder's Phase 1D spec):
 *  - asynchronous: `publish()` returns immediately; delivery happens on a
 *    background FIFO queue. A slow or crashing subscriber can never slow
 *    down or fail the business operation that emitted the event.
 *  - ordered: events are delivered in publish order, one event fully
 *    delivered (all subscribers) before the next starts. Ordering is a
 *    UX courtesy for transports — NO financial behavior may ever depend
 *    on it (the ledger is already consistent before any event exists).
 *  - isolated: one subscriber throwing never affects other subscribers,
 *    other events, or the publisher. Failures are logged and dropped.
 *  - no replay: nothing is stored; a subscriber sees only events
 *    published after it subscribed. No retries, no persistence, no broker.
 *
 * The bus knows NOTHING about any domain concept — it moves envelopes.
 * Any logic beyond routing/middleware is a design violation here.
 */

export type EventHandler<T extends EventType = EventType> = (
  event: NfosEvent<T>,
) => void | Promise<void>;

/** Koa-style: call `next(event)` to pass the event on (possibly annotated
 * with extra metadata); not calling it drops the event. */
export type EventMiddleware = (
  event: NfosEvent,
  next: (event: NfosEvent) => Promise<void>,
) => Promise<void>;

export interface Subscription {
  readonly id: string;
  unsubscribe(): void;
}

export interface EventPublisher {
  publish(event: NfosEvent): void;
}

export interface EventBus extends EventPublisher {
  subscribe<T extends EventType>(eventType: T, handler: EventHandler<T>): Subscription;
  subscribe(eventType: '*', handler: EventHandler): Subscription;
  unsubscribe(subscription: Subscription): void;
  use(middleware: EventMiddleware): void;
}

interface StoredSubscription {
  id: string;
  eventType: EventType | '*';
  handler: EventHandler;
}

export class InMemoryEventBus implements EventBus {
  private readonly subscriptions = new Map<string, StoredSubscription>();
  private readonly middlewares: EventMiddleware[] = [];
  private nextId = 1;
  /** Tail of the delivery queue — chaining onto it guarantees FIFO. */
  private queueTail: Promise<void> = Promise.resolve();

  constructor(
    private readonly onSubscriberError: (error: unknown, event: NfosEvent) => void = (
      error,
      event,
    ) => {
      // eslint-disable-next-line no-console -- last-resort sink; app wiring passes a real logger
      console.error('[event-bus] subscriber failed', { eventType: event.eventType, error });
    },
  ) {}

  publish(event: NfosEvent): void {
    // Chain onto the queue and return immediately. The catch is pure
    // belt-and-braces — deliver() already contains every failure.
    this.queueTail = this.queueTail.then(() => this.deliver(event)).catch(() => undefined);
  }

  subscribe(eventType: EventType | '*', handler: EventHandler): Subscription {
    const id = `sub-${this.nextId++}`;
    this.subscriptions.set(id, { id, eventType, handler });
    return {
      id,
      unsubscribe: () => {
        this.subscriptions.delete(id);
      },
    };
  }

  unsubscribe(subscription: Subscription): void {
    this.subscriptions.delete(subscription.id);
  }

  use(middleware: EventMiddleware): void {
    this.middlewares.push(middleware);
  }

  /** Resolves when every event published so far has been delivered —
   * for tests and graceful shutdown, never for business flow. */
  async waitForIdle(): Promise<void> {
    await this.queueTail;
  }

  private async deliver(event: NfosEvent): Promise<void> {
    // Compose the middleware chain; the innermost step fans out to
    // subscribers. A middleware that doesn't call next() drops the event.
    const dispatch = async (finalEvent: NfosEvent): Promise<void> => {
      for (const sub of this.subscriptions.values()) {
        if (sub.eventType !== '*' && sub.eventType !== finalEvent.eventType) {
          continue;
        }
        try {
          await sub.handler(finalEvent);
        } catch (error) {
          this.onSubscriberError(error, finalEvent);
        }
      }
    };

    let chain = dispatch;
    for (const middleware of [...this.middlewares].reverse()) {
      const next = chain;
      chain = async (e: NfosEvent) => middleware(e, next);
    }

    try {
      await chain(event);
    } catch (error) {
      this.onSubscriberError(error, event);
    }
  }
}

/**
 * Middleware: drops any event whose eventId has already been seen —
 * duplicate suppression for double-publish bugs. Bounded memory: remembers
 * the most recent `capacity` ids.
 */
export function createDuplicateSuppressionMiddleware(capacity = 1024): EventMiddleware {
  const seen = new Set<string>();
  return async (event, next) => {
    if (seen.has(event.eventId)) {
      return; // duplicate — dropped, next() never called
    }
    seen.add(event.eventId);
    if (seen.size > capacity) {
      const oldest = seen.values().next().value;
      if (oldest !== undefined) {
        seen.delete(oldest);
      }
    }
    await next(event);
  };
}

/** The process-wide bus. Services inject `EventPublisher` (the narrow
 * interface) and default to this instance; transports subscribe to it at
 * app startup. */
export const eventBus = new InMemoryEventBus();
eventBus.use(createDuplicateSuppressionMiddleware());

import { describe, expect, it, vi } from 'vitest';
import {
  InMemoryEventBus,
  createDuplicateSuppressionMiddleware,
} from '../../src/events/event-bus.js';
import { createEvent } from '../../src/events/event-factory.js';
import type { NfosEvent } from '../../src/events/catalog.js';

function sampleEvent(overrides: Partial<NfosEvent<'report.generated'>> = {}) {
  return { ...createEvent('report.generated', { reportType: 'trial-balance' }), ...overrides };
}

describe('InMemoryEventBus', () => {
  it('delivers a published event to a subscriber of that type', async () => {
    const bus = new InMemoryEventBus();
    const received: NfosEvent[] = [];
    bus.subscribe('report.generated', (e) => {
      received.push(e);
    });

    const event = sampleEvent();
    bus.publish(event);
    await bus.waitForIdle();

    expect(received).toHaveLength(1);
    expect(received[0]!.eventId).toBe(event.eventId);
  });

  it('supports multiple subscribers, including wildcard, all receiving the event', async () => {
    const bus = new InMemoryEventBus();
    const a: string[] = [];
    const b: string[] = [];
    const star: string[] = [];
    bus.subscribe('report.generated', (e) => {
      a.push(e.eventId);
    });
    bus.subscribe('report.generated', (e) => {
      b.push(e.eventId);
    });
    bus.subscribe('*', (e) => {
      star.push(e.eventId);
    });

    bus.publish(sampleEvent());
    await bus.waitForIdle();

    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(star).toHaveLength(1);
  });

  it('does not deliver to subscribers of other event types', async () => {
    const bus = new InMemoryEventBus();
    const received: string[] = [];
    bus.subscribe('journal.posted', (e) => {
      received.push(e.eventId);
    });

    bus.publish(sampleEvent());
    await bus.waitForIdle();
    expect(received).toHaveLength(0);
  });

  it('unsubscribe stops delivery (both via handle and via bus.unsubscribe)', async () => {
    const bus = new InMemoryEventBus();
    const received: string[] = [];
    const subA = bus.subscribe('report.generated', (e) => {
      received.push(`a-${e.eventId}`);
    });
    const subB = bus.subscribe('report.generated', (e) => {
      received.push(`b-${e.eventId}`);
    });

    subA.unsubscribe();
    bus.unsubscribe(subB);

    bus.publish(sampleEvent());
    await bus.waitForIdle();
    expect(received).toHaveLength(0);
  });

  it('preserves publish order across events (FIFO), even with async subscribers', async () => {
    const bus = new InMemoryEventBus();
    const order: string[] = [];
    bus.subscribe('*', async (e) => {
      // Random small delay — ordering must come from the queue, not luck.
      await new Promise((r) => setTimeout(r, Math.random() * 5));
      order.push(e.eventId);
    });

    const events = Array.from({ length: 10 }, () => sampleEvent());
    for (const e of events) {
      bus.publish(e);
    }
    await bus.waitForIdle();

    expect(order).toEqual(events.map((e) => e.eventId));
  });

  it('no replay: a late subscriber never sees earlier events', async () => {
    const bus = new InMemoryEventBus();
    bus.publish(sampleEvent());
    await bus.waitForIdle();

    const received: string[] = [];
    bus.subscribe('*', (e) => {
      received.push(e.eventId);
    });
    await bus.waitForIdle();
    expect(received).toHaveLength(0);

    bus.publish(sampleEvent());
    await bus.waitForIdle();
    expect(received).toHaveLength(1);
  });

  it('one subscriber throwing never affects other subscribers or the publisher', async () => {
    const errors: unknown[] = [];
    const bus = new InMemoryEventBus((error) => {
      errors.push(error);
    });
    const received: string[] = [];
    bus.subscribe('report.generated', () => {
      throw new Error('subscriber exploded');
    });
    bus.subscribe('report.generated', (e) => {
      received.push(e.eventId);
    });

    expect(() => bus.publish(sampleEvent())).not.toThrow();
    await bus.waitForIdle();

    expect(received).toHaveLength(1);
    expect(errors).toHaveLength(1);
  });

  it('middleware can annotate metadata and pass the event on', async () => {
    const bus = new InMemoryEventBus();
    bus.use(async (event, next) => {
      await next({ ...event, metadata: { ...event.metadata, stamped: true } });
    });
    let seen: NfosEvent | undefined;
    bus.subscribe('*', (e) => {
      seen = e;
    });

    bus.publish(sampleEvent());
    await bus.waitForIdle();
    expect(seen?.metadata.stamped).toBe(true);
  });

  it('middleware that does not call next() drops the event', async () => {
    const bus = new InMemoryEventBus();
    bus.use(async () => {
      /* drop everything */
    });
    const handler = vi.fn();
    bus.subscribe('*', handler);

    bus.publish(sampleEvent());
    await bus.waitForIdle();
    expect(handler).not.toHaveBeenCalled();
  });

  it('duplicate suppression: the same eventId published twice is delivered once', async () => {
    const bus = new InMemoryEventBus();
    bus.use(createDuplicateSuppressionMiddleware());
    const received: string[] = [];
    bus.subscribe('*', (e) => {
      received.push(e.eventId);
    });

    const event = sampleEvent();
    bus.publish(event);
    bus.publish(event); // double-publish bug simulation
    bus.publish(sampleEvent()); // a different event still flows
    await bus.waitForIdle();

    expect(received).toHaveLength(2);
    expect(new Set(received).size).toBe(2);
  });
});

describe('createEvent envelope', () => {
  it('stamps a unique eventId, server time, and null ids outside a request', () => {
    const a = createEvent('report.generated', { reportType: 'trial-balance' });
    const b = createEvent('report.generated', { reportType: 'trial-balance' });
    expect(a.eventId).not.toBe(b.eventId);
    expect(new Date(a.occurredAt).getTime()).toBeGreaterThan(0);
    expect(a.requestId).toBeNull();
    expect(a.correlationId).toBeNull();
    expect(a.eventType).toBe('report.generated');
  });
});

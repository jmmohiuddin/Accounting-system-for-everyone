import { describe, expect, it } from 'vitest';
import type { AuditEvent } from '@prisma/client';
import { InMemoryEventBus } from '../../src/events/event-bus.js';
import { createEvent } from '../../src/events/event-factory.js';
import { registerAuditChainSubscriber } from '../../src/events/audit-chain.subscriber.js';
import type {
  AuditTrailService,
  RecordAuditEventInput,
} from '../../src/services/audit-trail-service/types.js';

/**
 * The subscriber's own allowlist-filtering and entity-extraction logic,
 * proven against a capturing fake AuditTrailService — no DB, no real hash
 * chain, just "did the right domain events get forwarded, mapped
 * correctly." The hash-chain rule itself is AuditTrailService's own
 * responsibility, already covered by audit-trail.service.test.ts.
 */

class CapturingAuditTrailService implements AuditTrailService {
  recorded: RecordAuditEventInput[] = [];
  async record(input: RecordAuditEventInput) {
    this.recorded.push(input);
    return {} as AuditEvent;
  }
  async list() {
    return { events: [], nextCursor: null };
  }
  async getById(): Promise<AuditEvent> {
    throw new Error('not implemented in this fake');
  }
  async listForEntity() {
    return [];
  }
}

async function waitForBus(bus: InMemoryEventBus): Promise<void> {
  await bus.waitForIdle();
}

describe('registerAuditChainSubscriber', () => {
  it('chains an allowlisted event (journal.posted) with correct entity extraction', async () => {
    const bus = new InMemoryEventBus();
    const capturing = new CapturingAuditTrailService();
    registerAuditChainSubscriber(bus, capturing);

    bus.publish(
      createEvent('journal.posted', {
        entryId: 'e1',
        referenceNumber: 'JE-2026-000001',
        entryType: 'REVENUE',
        createdByFounderId: 'f1',
      }),
    );
    await waitForBus(bus);

    expect(capturing.recorded).toHaveLength(1);
    expect(capturing.recorded[0]).toMatchObject({
      eventType: 'journal.posted',
      entityType: 'journal-entry',
      entityId: 'e1',
      founderId: 'f1',
    });
  });

  it('extracts entity/founder correctly for auth.login.failed', async () => {
    const bus = new InMemoryEventBus();
    const capturing = new CapturingAuditTrailService();
    registerAuditChainSubscriber(bus, capturing);

    bus.publish(
      createEvent('auth.login.failed', {
        attemptedNameRecognized: false,
        founderId: null,
        stage: 'password',
      }),
    );
    await waitForBus(bus);

    expect(capturing.recorded[0]).toMatchObject({
      eventType: 'auth.login.failed',
      entityType: 'founder',
      entityId: null,
      founderId: null,
    });
    expect(
      (capturing.recorded[0]?.payload as { attemptedNameRecognized: boolean })
        .attemptedNameRecognized,
    ).toBe(false);
  });

  it('does NOT chain a derived/non-action event (dashboard.changed)', async () => {
    const bus = new InMemoryEventBus();
    const capturing = new CapturingAuditTrailService();
    registerAuditChainSubscriber(bus, capturing);

    bus.publish(createEvent('dashboard.changed', { cause: 'journal.posted' }));
    await waitForBus(bus);

    expect(capturing.recorded).toHaveLength(0);
  });

  it('does NOT chain equity.changed or reference-number.assigned (byproducts of journal.posted)', async () => {
    const bus = new InMemoryEventBus();
    const capturing = new CapturingAuditTrailService();
    registerAuditChainSubscriber(bus, capturing);

    bus.publish(createEvent('equity.changed', { founderIds: ['f1'], entryId: 'e1' }));
    bus.publish(
      createEvent('reference-number.assigned', {
        entryId: 'e1',
        referenceNumber: 'JE-2026-000001',
      }),
    );
    await waitForBus(bus);

    expect(capturing.recorded).toHaveLength(0);
  });

  it('chains money-account.created with a null founderId (no founder field on that payload)', async () => {
    const bus = new InMemoryEventBus();
    const capturing = new CapturingAuditTrailService();
    registerAuditChainSubscriber(bus, capturing);

    bus.publish(
      createEvent('money-account.created', {
        moneyAccountId: 'm1',
        name: 'Main Bank',
        moneyAccountType: 'BANK',
      }),
    );
    await waitForBus(bus);

    expect(capturing.recorded[0]).toMatchObject({
      entityType: 'money-account',
      entityId: 'm1',
      founderId: null,
    });
  });
});

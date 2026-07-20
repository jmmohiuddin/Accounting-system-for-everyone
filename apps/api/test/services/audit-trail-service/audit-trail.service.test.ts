import { describe, expect, it } from 'vitest';
import type { AuditEvent } from '@prisma/client';
import { AUDIT_CHAIN_GENESIS, computeAuditHash } from '../../../src/lib/audit-hash.js';
import { AuditTrailServiceImpl } from '../../../src/services/audit-trail-service/audit-trail.service.js';
import { NotFoundError } from '../../../src/errors/AppError.js';
import type {
  AuditEventCreateData,
  AuditEventListFilters,
  AuditEventPage,
  AuditEventPaginationOptions,
  AuditEventRepository,
} from '../../../src/repositories/audit-event-repository/types.js';
import type {
  AuditChainUnitOfWork,
  AuditChainWriteContext,
} from '../../../src/repositories/audit-chain-unit-of-work/types.js';

/**
 * AuditTrailServiceImpl against an in-memory fake repository — same
 * dependency-injection pattern as every other Service Layer unit test in
 * this project (test/repositories/dependency-injection.test.ts,
 * test/services/auth-service/auth.service.mfa.test.ts). No live database
 * needed: this proves the hash-chain RULE (sequence/prevHash/hash
 * computation) is correct in isolation from Postgres.
 */

class InMemoryAuditEventRepository implements AuditEventRepository {
  events: AuditEvent[] = [];

  async findLatest(): Promise<AuditEvent | null> {
    return this.events.length > 0 ? (this.events[this.events.length - 1] ?? null) : null;
  }

  async create(data: AuditEventCreateData): Promise<AuditEvent> {
    const row = { ...data, createdAt: new Date() } as AuditEvent;
    this.events.push(row);
    return row;
  }

  async findById(id: string): Promise<AuditEvent | null> {
    return this.events.find((e) => e.id === id) ?? null;
  }

  async findMany(
    filters: AuditEventListFilters = {},
    pagination: AuditEventPaginationOptions = {},
  ): Promise<AuditEventPage> {
    let filtered = [...this.events].reverse();
    if (filters.entityType) filtered = filtered.filter((e) => e.entityType === filters.entityType);
    if (filters.entityId) filtered = filtered.filter((e) => e.entityId === filters.entityId);
    if (filters.eventType) filtered = filtered.filter((e) => e.eventType === filters.eventType);
    if (filters.founderId) filtered = filtered.filter((e) => e.founderId === filters.founderId);
    const limit = pagination.limit ?? 50;
    return { events: filtered.slice(0, limit), nextCursor: null };
  }

  async findAllOrderedBySequence(): Promise<AuditEvent[]> {
    return [...this.events].sort((a, b) => (a.sequence < b.sequence ? -1 : 1));
  }

  async count(): Promise<number> {
    return this.events.length;
  }
}

/** A "SERIALIZABLE transaction" that's really just synchronous JS —
 * sufficient here since the fake repository has no real concurrency to
 * arbitrate; the real Postgres-backed implementation is what the live-DB
 * integration test (test/api/audit-trail-flow.test.ts) exercises. */
class InMemoryAuditChainUnitOfWork implements AuditChainUnitOfWork {
  constructor(private readonly repo: AuditEventRepository) {}
  async runSerializable<T>(fn: (ctx: AuditChainWriteContext) => Promise<T>): Promise<T> {
    return fn({ auditEventRepository: this.repo });
  }
}

function makeService() {
  const repo = new InMemoryAuditEventRepository();
  const unitOfWork = new InMemoryAuditChainUnitOfWork(repo);
  const service = new AuditTrailServiceImpl(unitOfWork, repo);
  return { service, repo };
}

describe('AuditTrailServiceImpl', () => {
  describe('record', () => {
    it('the first event ever recorded has sequence 1, a null prevHash, and a hash chained off the genesis marker', async () => {
      const { service } = makeService();
      const event = await service.record({
        eventType: 'tag.created',
        entityType: 'tag',
        entityId: 't1',
        founderId: null,
        payload: { tagId: 't1', name: 'Tag 1' },
        occurredAt: '2026-01-01T00:00:00.000Z',
        requestId: 'r1',
        correlationId: 'c1',
      });

      expect(event.sequence).toBe(1n);
      expect(event.prevHash).toBeNull();
      expect(event.hash).toBe(
        computeAuditHash(
          {
            sequence: '1',
            eventType: 'tag.created',
            entityType: 'tag',
            entityId: 't1',
            founderId: null,
            payload: { tagId: 't1', name: 'Tag 1' },
            occurredAt: '2026-01-01T00:00:00.000Z',
          },
          AUDIT_CHAIN_GENESIS,
        ),
      );
    });

    it("each subsequent event increments sequence and chains prevHash off the previous event's hash", async () => {
      const { service } = makeService();
      const first = await service.record({
        eventType: 'tag.created',
        entityType: 'tag',
        entityId: 't1',
        founderId: null,
        payload: { tagId: 't1' },
        occurredAt: '2026-01-01T00:00:00.000Z',
        requestId: null,
        correlationId: null,
      });
      const second = await service.record({
        eventType: 'tag.renamed',
        entityType: 'tag',
        entityId: 't1',
        founderId: null,
        payload: { tagId: 't1', name: 'Renamed' },
        occurredAt: '2026-01-01T00:00:01.000Z',
        requestId: null,
        correlationId: null,
      });

      expect(second.sequence).toBe(2n);
      expect(second.prevHash).toBe(first.hash);
      expect(second.hash).not.toBe(first.hash);
    });

    it('a self-consistent run of many events produces a chain that passes verification', async () => {
      const { service, repo } = makeService();
      for (let i = 0; i < 10; i++) {
        await service.record({
          eventType: 'tag.created',
          entityType: 'tag',
          entityId: `t${i}`,
          founderId: null,
          payload: { tagId: `t${i}` },
          occurredAt: new Date(2026, 0, 1, 0, 0, i).toISOString(),
          requestId: null,
          correlationId: null,
        });
      }
      const { runAuditTrailVerification } =
        await import('../../../src/verification/audit-trail-verification.js');
      const report = await runAuditTrailVerification(await repo.findAllOrderedBySequence());
      expect(report.summary.overallStatus).toBe('PASS');
    });
  });

  describe('reads', () => {
    it('getById throws NotFoundError for an unknown id', async () => {
      const { service } = makeService();
      await expect(service.getById('nope')).rejects.toBeInstanceOf(NotFoundError);
    });

    it('listForEntity returns only events for that entity', async () => {
      const { service } = makeService();
      await service.record({
        eventType: 'tag.created',
        entityType: 'tag',
        entityId: 't1',
        founderId: null,
        payload: {},
        occurredAt: '2026-01-01T00:00:00.000Z',
        requestId: null,
        correlationId: null,
      });
      await service.record({
        eventType: 'money-account.created',
        entityType: 'money-account',
        entityId: 'm1',
        founderId: null,
        payload: {},
        occurredAt: '2026-01-01T00:00:01.000Z',
        requestId: null,
        correlationId: null,
      });

      const forTag = await service.listForEntity('tag', 't1');
      expect(forTag).toHaveLength(1);
      expect(forTag[0]?.entityId).toBe('t1');
    });
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { Client, Deal } from '@prisma/client';
import { NotFoundError, ValidationError } from '../../../src/errors/AppError.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import { DealServiceImpl } from '../../../src/services/deal-service/deal.service.js';
import type { ClientRepository } from '../../../src/repositories/client-repository/types.js';
import type { DealRepository } from '../../../src/repositories/deal-repository/types.js';

/**
 * Deal (Client Management & Business Operations, founder decisions
 * 2026-07-31/2026-08-09). Deal never posts to the ledger itself, so this
 * suite is pure validation/orchestration — no live database needed, no
 * atomicity concern (unlike Office Expense).
 */

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

function fakeEvents(): EventPublisher & { events: NfosEvent[] } {
  const events: NfosEvent[] = [];
  return {
    events,
    publish: (event: NfosEvent) => {
      events.push(event);
    },
  };
}

const CLIENT: Client = {
  id: 'client-1',
  name: 'Acme Corp',
  contactInfo: null,
  companyName: null,
  phone: null,
  email: null,
  address: null,
  logoUrl: null,
  notes: null,
  notesUpdatedAt: null,
  // FR-70 (20260817160000). 15 is the column's own default — the value
  // every pre-existing client received — so this fixture goes on standing
  // for "a client nobody has configured", which is what these tests need it
  // to be. `null` is a credit limit deliberately not agreed, never zero.
  paymentTermDays: 15,
  creditLimit: null,
  archivedAt: null,
  createdAt: new Date(),
};

class FakeDealRepo implements DealRepository {
  rows = new Map<string, Deal>();
  async create(data: Parameters<DealRepository['create']>[0]) {
    const row = {
      ...data,
      description: data.description ?? null,
      expectedDeliveryDate: data.expectedDeliveryDate ?? null,
      paymentTerms: data.paymentTerms ?? null,
      deliverables: data.deliverables ?? null,
      includedFeatures: data.includedFeatures ?? null,
      notes: data.notes ?? null,
      totalValue: d(String(data.totalValue)),
      status: 'DRAFT',
      completedAt: null,
      archivedAt: null,
      createdAt: new Date(),
    } as Deal;
    this.rows.set(row.id, row);
    return row;
  }
  async findMany(filter: Parameters<DealRepository['findMany']>[0] = {}) {
    return [...this.rows.values()].filter(
      (deal) =>
        (filter.includeArchived || !deal.archivedAt) &&
        (!filter.clientId || deal.clientId === filter.clientId) &&
        (!filter.status || deal.status === filter.status),
    );
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async update(id: string, data: Parameters<DealRepository['update']>[1]) {
    const row = this.rows.get(id)!;
    const { totalValue, ...rest } = data;
    const updated: Deal = {
      ...row,
      ...rest,
      totalValue: totalValue !== undefined ? d(String(totalValue)) : row.totalValue,
    };
    this.rows.set(id, updated);
    return updated;
  }
  async markCompleted(id: string) {
    const row = this.rows.get(id)!;
    const updated = { ...row, status: 'COMPLETED' as const, completedAt: new Date() };
    this.rows.set(id, updated);
    return updated;
  }
  async archive(id: string) {
    const row = this.rows.get(id)!;
    this.rows.set(id, { ...row, archivedAt: new Date() });
  }
}

describe('DealServiceImpl', () => {
  let deals: FakeDealRepo;
  let clients: ClientRepository;
  let events: ReturnType<typeof fakeEvents>;
  let service: DealServiceImpl;

  beforeEach(() => {
    deals = new FakeDealRepo();
    clients = {
      create: vi.fn(),
      findMany: vi.fn(),
      findById: vi.fn(async (id: string) => (id === CLIENT.id ? CLIENT : null)),
      update: vi.fn(),
      archive: vi.fn(),
      search: vi.fn(async () => []),
    };
    events = fakeEvents();
    service = new DealServiceImpl(deals, clients, events);
  });

  describe('createDeal', () => {
    it('rejects a blank title', async () => {
      await expect(
        service.createDeal({
          clientId: CLIENT.id,
          title: '   ',
          totalValue: '1000.00',
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects a non-positive total value', async () => {
      await expect(
        service.createDeal({
          clientId: CLIENT.id,
          title: 'Website Rebuild',
          totalValue: '0.00',
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects an unknown client', async () => {
      await expect(
        service.createDeal({
          clientId: 'missing',
          title: 'Website Rebuild',
          totalValue: '1000.00',
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(NotFoundError);
    });

    it('rejects an expected delivery date before the start date', async () => {
      await expect(
        service.createDeal({
          clientId: CLIENT.id,
          title: 'Website Rebuild',
          totalValue: '1000.00',
          startDate: new Date('2026-06-01'),
          expectedDeliveryDate: new Date('2026-05-01'),
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('creates a Deal in DRAFT status and publishes deal.created', async () => {
      const deal = await service.createDeal({
        clientId: CLIENT.id,
        title: 'Website Rebuild',
        totalValue: '1000.00',
        createdByFounderId: 'founder-1',
      });
      expect(deal.status).toBe('DRAFT');
      expect(deal.totalValue.toFixed(2)).toBe('1000.00');
      expect(events.events.map((e) => e.eventType)).toContain('deal.created');
    });
  });

  describe('updateDeal', () => {
    it('throws NotFoundError for an unknown deal', async () => {
      await expect(service.updateDeal('missing', { title: 'X' })).rejects.toThrow(NotFoundError);
    });

    it('rejects updating a completed Deal', async () => {
      const deal = await service.createDeal({
        clientId: CLIENT.id,
        title: 'Website Rebuild',
        totalValue: '1000.00',
        createdByFounderId: 'founder-1',
      });
      await service.markCompleted(deal.id);
      await expect(service.updateDeal(deal.id, { title: 'Renamed' })).rejects.toThrow(
        ValidationError,
      );
    });
  });

  describe('markCompleted', () => {
    it('sets status to COMPLETED and stamps completedAt exactly once', async () => {
      const deal = await service.createDeal({
        clientId: CLIENT.id,
        title: 'Website Rebuild',
        totalValue: '1000.00',
        createdByFounderId: 'founder-1',
      });
      const completed = await service.markCompleted(deal.id);
      expect(completed.status).toBe('COMPLETED');
      expect(completed.completedAt).not.toBeNull();
      expect(events.events.map((e) => e.eventType)).toContain('deal.completed');
    });

    it('rejects completing an already-completed Deal', async () => {
      const deal = await service.createDeal({
        clientId: CLIENT.id,
        title: 'Website Rebuild',
        totalValue: '1000.00',
        createdByFounderId: 'founder-1',
      });
      await service.markCompleted(deal.id);
      await expect(service.markCompleted(deal.id)).rejects.toThrow(ValidationError);
    });

    it('rejects completing a cancelled Deal', async () => {
      const deal = await service.createDeal({
        clientId: CLIENT.id,
        title: 'Website Rebuild',
        totalValue: '1000.00',
        createdByFounderId: 'founder-1',
      });
      await service.updateDeal(deal.id, { status: 'CANCELLED' });
      await expect(service.markCompleted(deal.id)).rejects.toThrow(ValidationError);
    });
  });

  describe('archiveDeal', () => {
    it('throws NotFoundError for an unknown deal', async () => {
      await expect(service.archiveDeal('missing')).rejects.toThrow(NotFoundError);
    });

    it('archives and publishes deal.archived', async () => {
      const deal = await service.createDeal({
        clientId: CLIENT.id,
        title: 'Website Rebuild',
        totalValue: '1000.00',
        createdByFounderId: 'founder-1',
      });
      await service.archiveDeal(deal.id);
      const archived = await deals.findById(deal.id);
      expect(archived!.archivedAt).not.toBeNull();
      expect(events.events.map((e) => e.eventType)).toContain('deal.archived');
    });
  });

  describe('listDeals / getDeal', () => {
    it('getDeal throws NotFoundError for an unknown deal', async () => {
      await expect(service.getDeal('missing')).rejects.toThrow(NotFoundError);
    });

    it('listDeals filters by clientId', async () => {
      await service.createDeal({
        clientId: CLIENT.id,
        title: 'Deal A',
        totalValue: '500.00',
        createdByFounderId: 'founder-1',
      });
      const results = await service.listDeals({ clientId: CLIENT.id });
      expect(results).toHaveLength(1);
      expect(results[0]!.title).toBe('Deal A');
    });
  });
});

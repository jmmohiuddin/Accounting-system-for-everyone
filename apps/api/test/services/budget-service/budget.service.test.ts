import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { Budget } from '@prisma/client';
import { NotFoundError, ValidationError } from '../../../src/errors/AppError.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import { BudgetServiceImpl } from '../../../src/services/budget-service/budget.service.js';
import type { AccountRepository } from '../../../src/repositories/account-repository/types.js';
import type { BudgetRepository } from '../../../src/repositories/budget-repository/types.js';
import type { BalanceEngine } from '../../../src/services/balance-engine/types.js';
import { makeAccount } from '../../helpers/account-fixture.js';
import { fakeAccountWrites } from '../../helpers/account-repository-fake.js';

/**
 * Budget (Architecture §16, founder decision 2026-08-10). A Budget never
 * posts to the ledger, so this suite is pure validation/orchestration —
 * no live database needed. `used`/`remaining`/`usedPercentage`/`status`
 * are exercised against a fake BalanceEngine standing in for
 * `getAccountMovementForPeriod`, never a real Postgres aggregate (that
 * primitive already has its own coverage under balance-engine).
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

// Budgets are set against a founder-chosen CATEGORY, which genuinely is
// picked by code — neither of these carries an engine role.
const OFFICE_SUPPLIES = makeAccount({
  id: 'account-office-supplies',
  code: '6100',
  name: 'Office Supplies',
  type: 'EXPENSE',
});

const REVENUE_ACCOUNT = makeAccount({
  id: 'account-revenue',
  code: '4000',
  name: 'Service Revenue',
  type: 'REVENUE',
});

class FakeBudgetRepo implements BudgetRepository {
  rows = new Map<string, Budget>();
  async create(data: Parameters<BudgetRepository['create']>[0]) {
    const row: Budget = {
      id: data.id,
      categoryAccountId: data.categoryAccountId,
      month: data.month,
      amount: d(String(data.amount)),
      createdByFounderId: data.createdByFounderId,
      archivedAt: null,
      createdAt: new Date(),
    };
    this.rows.set(row.id, row);
    return row;
  }
  async findMany(filter: Parameters<BudgetRepository['findMany']>[0] = {}) {
    return [...this.rows.values()].filter(
      (budget) =>
        (filter.includeArchived || !budget.archivedAt) &&
        (!filter.month || budget.month.getTime() === filter.month.getTime()) &&
        (!filter.categoryAccountId || budget.categoryAccountId === filter.categoryAccountId),
    );
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async update(id: string, data: Parameters<BudgetRepository['update']>[1]) {
    const row = this.rows.get(id)!;
    const updated: Budget = { ...row, amount: d(String(data.amount)) };
    this.rows.set(id, updated);
    return updated;
  }
  async archive(id: string) {
    const row = this.rows.get(id)!;
    this.rows.set(id, { ...row, archivedAt: new Date() });
  }
}

function fakeAccounts(): AccountRepository {
  return {
    findMany: vi.fn(),
    findByCode: vi.fn(async (code: string) => {
      if (code === OFFICE_SUPPLIES.code) return OFFICE_SUPPLIES;
      if (code === REVENUE_ACCOUNT.code) return REVENUE_ACCOUNT;
      return null;
    }),
    findById: vi.fn(async (id: string) => (id === OFFICE_SUPPLIES.id ? OFFICE_SUPPLIES : null)),
    ...fakeAccountWrites(),
    findFirstByFounderAndSubtype: vi.fn(),
    findBySystemRole: vi.fn(),
    findAllWithSystemRole: vi.fn(),
    getByCodeOrThrow: vi.fn(),
    getByIdOrThrow: vi.fn(async (id: string) => {
      if (id === OFFICE_SUPPLIES.id) return OFFICE_SUPPLIES;
      throw new NotFoundError(`Account ${id} does not exist`);
    }),
    getFirstByFounderAndSubtypeOrThrow: vi.fn(),
  };
}

function fakeBalances(movement: string): BalanceEngine {
  return {
    getMoneyAccountBalance: vi.fn(),
    getMoneyAccountBalanceAsOf: vi.fn(),
    getAllMoneyAccountBalances: vi.fn(),
    getTotalLiquidBalance: vi.fn(),
    getAccountBalance: vi.fn(),
    getAccountMovementForPeriod: vi.fn(async () => d(movement)),
    getFounderEquity: vi.fn(),
    getAllFounderEquity: vi.fn(),
    getTrialBalanceTotals: vi.fn(),
  };
}

const AUGUST_2026 = new Date(Date.UTC(2026, 7, 1));

describe('BudgetServiceImpl', () => {
  let budgets: FakeBudgetRepo;
  let accounts: AccountRepository;
  let events: ReturnType<typeof fakeEvents>;

  beforeEach(() => {
    budgets = new FakeBudgetRepo();
    accounts = fakeAccounts();
    events = fakeEvents();
  });

  function makeService(movement = '0.00'): BudgetServiceImpl {
    return new BudgetServiceImpl(budgets, accounts, fakeBalances(movement), events);
  }

  describe('createBudget', () => {
    it('rejects a non-positive amount', async () => {
      await expect(
        makeService().createBudget({
          categoryAccountCode: OFFICE_SUPPLIES.code,
          month: AUGUST_2026,
          amount: '0.00',
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects an unknown category code', async () => {
      await expect(
        makeService().createBudget({
          categoryAccountCode: '9999',
          month: AUGUST_2026,
          amount: '500.00',
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(NotFoundError);
    });

    it('rejects a category that is not an EXPENSE account', async () => {
      await expect(
        makeService().createBudget({
          categoryAccountCode: REVENUE_ACCOUNT.code,
          month: AUGUST_2026,
          amount: '500.00',
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects a duplicate active Budget for the same category and month', async () => {
      const service = makeService();
      await service.createBudget({
        categoryAccountCode: OFFICE_SUPPLIES.code,
        month: AUGUST_2026,
        amount: '500.00',
        createdByFounderId: 'founder-1',
      });
      await expect(
        service.createBudget({
          categoryAccountCode: OFFICE_SUPPLIES.code,
          month: AUGUST_2026,
          amount: '600.00',
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('allows a fresh Budget once the earlier one for that category/month is archived', async () => {
      const service = makeService();
      const first = await service.createBudget({
        categoryAccountCode: OFFICE_SUPPLIES.code,
        month: AUGUST_2026,
        amount: '500.00',
        createdByFounderId: 'founder-1',
      });
      await service.archiveBudget(first.budget.id);
      const second = await service.createBudget({
        categoryAccountCode: OFFICE_SUPPLIES.code,
        month: AUGUST_2026,
        amount: '600.00',
        createdByFounderId: 'founder-1',
      });
      expect(second.budget.amount.toFixed(2)).toBe('600.00');
    });

    it('creates a Budget and publishes budget.created', async () => {
      const result = await makeService('200.00').createBudget({
        categoryAccountCode: OFFICE_SUPPLIES.code,
        month: AUGUST_2026,
        amount: '500.00',
        createdByFounderId: 'founder-1',
      });
      expect(result.budget.amount.toFixed(2)).toBe('500.00');
      expect(result.categoryAccount.id).toBe(OFFICE_SUPPLIES.id);
      expect(events.events.map((e) => e.eventType)).toContain('budget.created');
    });
  });

  describe('used/remaining/status computation', () => {
    it('reports OK below the 90% threshold', async () => {
      const result = await makeService('450.00').createBudget({
        categoryAccountCode: OFFICE_SUPPLIES.code,
        month: AUGUST_2026,
        amount: '1000.00',
        createdByFounderId: 'founder-1',
      });
      expect(result.used.toFixed(2)).toBe('450.00');
      expect(result.remaining.toFixed(2)).toBe('550.00');
      expect(result.usedPercentage).toBe(45);
      expect(result.status).toBe('OK');
    });

    it('reports WARNING at exactly the 90% threshold', async () => {
      const result = await makeService('900.00').createBudget({
        categoryAccountCode: OFFICE_SUPPLIES.code,
        month: AUGUST_2026,
        amount: '1000.00',
        createdByFounderId: 'founder-1',
      });
      expect(result.usedPercentage).toBe(90);
      expect(result.status).toBe('WARNING');
    });

    it('reports EXCEEDED at exactly the 100% threshold', async () => {
      const result = await makeService('1000.00').createBudget({
        categoryAccountCode: OFFICE_SUPPLIES.code,
        month: AUGUST_2026,
        amount: '1000.00',
        createdByFounderId: 'founder-1',
      });
      expect(result.usedPercentage).toBe(100);
      expect(result.status).toBe('EXCEEDED');
    });

    it('reports EXCEEDED with remaining below zero when spend overshoots', async () => {
      const result = await makeService('1200.00').createBudget({
        categoryAccountCode: OFFICE_SUPPLIES.code,
        month: AUGUST_2026,
        amount: '1000.00',
        createdByFounderId: 'founder-1',
      });
      expect(result.remaining.toFixed(2)).toBe('-200.00');
      expect(result.status).toBe('EXCEEDED');
    });

    it('clamps used at zero when the period movement is negative', async () => {
      const result = await makeService('-50.00').createBudget({
        categoryAccountCode: OFFICE_SUPPLIES.code,
        month: AUGUST_2026,
        amount: '1000.00',
        createdByFounderId: 'founder-1',
      });
      expect(result.used.toFixed(2)).toBe('0.00');
      expect(result.status).toBe('OK');
    });
  });

  describe('getBudget / listBudgets', () => {
    it('getBudget throws NotFoundError for an unknown id', async () => {
      await expect(makeService().getBudget('missing')).rejects.toThrow(NotFoundError);
    });

    it('listBudgets returns every active Budget with computed figures', async () => {
      const service = makeService('100.00');
      await service.createBudget({
        categoryAccountCode: OFFICE_SUPPLIES.code,
        month: AUGUST_2026,
        amount: '500.00',
        createdByFounderId: 'founder-1',
      });
      const results = await service.listBudgets({ month: AUGUST_2026 });
      expect(results).toHaveLength(1);
      expect(results[0]!.used.toFixed(2)).toBe('100.00');
    });
  });

  describe('updateBudget', () => {
    it('throws NotFoundError for an unknown Budget', async () => {
      await expect(makeService().updateBudget('missing', { amount: '100.00' })).rejects.toThrow(
        NotFoundError,
      );
    });

    it('rejects a non-positive amount', async () => {
      const service = makeService();
      const created = await service.createBudget({
        categoryAccountCode: OFFICE_SUPPLIES.code,
        month: AUGUST_2026,
        amount: '500.00',
        createdByFounderId: 'founder-1',
      });
      await expect(service.updateBudget(created.budget.id, { amount: '0.00' })).rejects.toThrow(
        ValidationError,
      );
    });

    it('updates the amount and publishes budget.updated', async () => {
      const service = makeService();
      const created = await service.createBudget({
        categoryAccountCode: OFFICE_SUPPLIES.code,
        month: AUGUST_2026,
        amount: '500.00',
        createdByFounderId: 'founder-1',
      });
      const updated = await service.updateBudget(created.budget.id, { amount: '750.00' });
      expect(updated.budget.amount.toFixed(2)).toBe('750.00');
      expect(events.events.map((e) => e.eventType)).toContain('budget.updated');
    });
  });

  describe('archiveBudget', () => {
    it('throws NotFoundError for an unknown Budget', async () => {
      await expect(makeService().archiveBudget('missing')).rejects.toThrow(NotFoundError);
    });

    it('archives and publishes budget.archived', async () => {
      const service = makeService();
      const created = await service.createBudget({
        categoryAccountCode: OFFICE_SUPPLIES.code,
        month: AUGUST_2026,
        amount: '500.00',
        createdByFounderId: 'founder-1',
      });
      await service.archiveBudget(created.budget.id);
      const archived = await budgets.findById(created.budget.id);
      expect(archived!.archivedAt).not.toBeNull();
      expect(events.events.map((e) => e.eventType)).toContain('budget.archived');
    });
  });
});

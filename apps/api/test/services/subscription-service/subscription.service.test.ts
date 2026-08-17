import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type {
  AccountRole,
  MoneyAccount,
  Policy,
  RecurringItem,
  RecurringItemRenewal,
} from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { NotFoundError, ValidationError } from '../../../src/errors/AppError.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import { SubscriptionServiceImpl } from '../../../src/services/subscription-service/subscription.service.js';
import type { AccountRepository } from '../../../src/repositories/account-repository/types.js';
import type { MoneyAccountRepository } from '../../../src/repositories/money-account-repository/types.js';
import type { PolicyRepository } from '../../../src/repositories/policy-repository/types.js';
import type { RecurringItemRepository } from '../../../src/repositories/recurring-item-repository/types.js';
import type { RecurringItemRenewalRepository } from '../../../src/repositories/recurring-item-renewal-repository/types.js';
import type {
  SubscriptionUnitOfWork,
  SubscriptionWriteContext,
} from '../../../src/repositories/subscription-unit-of-work/types.js';
import type {
  JournalLineInput,
  JournalPostingService,
} from '../../../src/services/journal-posting/types.js';
import type { AccountResolver } from '../../../src/services/account-resolver/types.js';
import { makeAccount } from '../../helpers/account-fixture.js';
import { fakeAccountWrites } from '../../helpers/account-repository-fake.js';

/**
 * Service-level orchestration rules NOT already covered by a live-database
 * test: validation guards, NotFoundError paths, defaulting (amount/money
 * account default to the subscription's own registered values),
 * archived-subscription rejection, and the reminder-window Policy read.
 * Every ledger-writing dependency is a hand-written fake here — this
 * suite proves the SERVICE calls them correctly, never that the ledger
 * itself is correct (that's subscription.atomicity.test.ts, against the
 * real database). Mirrors asset-register.service.test.ts exactly.
 */

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

class FakeRecurringItemRepo implements RecurringItemRepository {
  rows = new Map<string, RecurringItem>();
  async create(data: Parameters<RecurringItemRepository['create']>[0]): Promise<RecurringItem> {
    const row: RecurringItem = {
      id: data.id,
      name: data.name,
      vendorId: data.vendorId ?? null,
      categoryAccountId: data.categoryAccountId,
      amount: d(String(data.amount)),
      cycle: data.cycle,
      nextRenewalDate: data.nextRenewalDate,
      moneyAccountId: data.moneyAccountId,
      owningFounderId: data.owningFounderId,
      createdByFounderId: data.createdByFounderId,
      archivedAt: null,
      createdAt: new Date(),
    };
    this.rows.set(row.id, row);
    return row;
  }
  async findMany(filter: Parameters<RecurringItemRepository['findMany']>[0] = {}) {
    return [...this.rows.values()].filter(
      (r) =>
        (filter.includeArchived || !r.archivedAt) &&
        (!filter.vendorId || r.vendorId === filter.vendorId),
    );
  }
  async findById(id: string) {
    const row = this.rows.get(id);
    if (!row) return null;
    return { ...row, renewals: [] };
  }
  async update(id: string, data: Parameters<RecurringItemRepository['update']>[1]) {
    const row = this.rows.get(id)!;
    const updated: RecurringItem = {
      ...row,
      ...data,
      amount: data.amount !== undefined ? d(String(data.amount)) : row.amount,
    };
    this.rows.set(id, updated);
    return updated;
  }
  async archive(id: string) {
    const row = this.rows.get(id)!;
    this.rows.set(id, { ...row, archivedAt: new Date() });
  }
}

class FakeRenewalRepo implements RecurringItemRenewalRepository {
  rows: RecurringItemRenewal[] = [];
  async create(
    data: Parameters<RecurringItemRenewalRepository['create']>[0],
  ): Promise<RecurringItemRenewal> {
    const row: RecurringItemRenewal = {
      id: data.id,
      recurringItemId: data.recurringItemId,
      amount: d(String(data.amount)),
      renewalDate: data.renewalDate,
      journalEntryId: data.journalEntryId,
      createdByFounderId: data.createdByFounderId,
      createdAt: new Date(),
    };
    this.rows.push(row);
    return row;
  }
  async findByRecurringItem(recurringItemId: string) {
    return this.rows.filter((r) => r.recurringItemId === recurringItemId);
  }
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

// The category account keeps a code — a founder picks a subscription's
// category by code. The two money GL accounts are found by role instead,
// so their codes are deliberately not the seeded ones.
const TOOLING_ACCOUNT = makeAccount({
  id: 'account-tooling',
  code: '6200',
  name: 'Tooling & Subscriptions',
  type: 'EXPENSE',
});

const BANK_GL_ACCOUNT = makeAccount({
  id: 'account-bank-gl',
  code: '9501',
  name: 'Bank Account(s)',
  type: 'ASSET',
  systemRole: 'BANK',
});

const WALLET_GL_ACCOUNT = makeAccount({
  id: 'account-wallet-gl',
  code: '9502',
  name: 'Mobile Wallet (bKash/Nagad)',
  type: 'ASSET',
  systemRole: 'MOBILE_WALLET',
});

const MONEY_ACCOUNT: MoneyAccount = {
  id: 'money-1',
  type: 'BANK',
  name: 'Test Bank',
  archivedAt: null,
  createdAt: new Date(),
};

const OTHER_MONEY_ACCOUNT: MoneyAccount = {
  id: 'money-2',
  type: 'WALLET',
  name: 'Test Wallet',
  archivedAt: null,
  createdAt: new Date(),
};

describe('SubscriptionServiceImpl', () => {
  let subscriptions: FakeRecurringItemRepo;
  let renewals: FakeRenewalRepo;
  let accounts: AccountRepository;
  let resolver: AccountResolver;
  let moneyAccounts: MoneyAccountRepository;
  let policies: PolicyRepository;
  let journalPosting: JournalPostingService;
  let subscriptionUow: SubscriptionUnitOfWork;
  let events: ReturnType<typeof fakeEvents>;
  let service: SubscriptionServiceImpl;
  let postedInputs: { entryType: string; lines: JournalLineInput[] }[];

  beforeEach(() => {
    subscriptions = new FakeRecurringItemRepo();
    renewals = new FakeRenewalRepo();
    postedInputs = [];

    accounts = {
      findMany: vi.fn(),
      findByCode: vi.fn(async (code: string) => (code === '6200' ? TOOLING_ACCOUNT : null)),
      findById: vi.fn(),
      ...fakeAccountWrites(),
      findFirstByFounderAndSubtype: vi.fn(),
      findBySystemRole: vi.fn(),
      findAllWithSystemRole: vi.fn(),
      getByCodeOrThrow: vi.fn(),
      getByIdOrThrow: vi.fn(),
      getFirstByFounderAndSubtypeOrThrow: vi.fn(),
    };

    moneyAccounts = {
      create: vi.fn(),
      findMany: vi.fn(),
      findById: vi.fn(async (id: string) => {
        if (id === MONEY_ACCOUNT.id) return MONEY_ACCOUNT;
        if (id === OTHER_MONEY_ACCOUNT.id) return OTHER_MONEY_ACCOUNT;
        return null;
      }),
      archive: vi.fn(),
      rename: vi.fn(),
    };

    policies = {
      findAll: vi.fn(),
      // `PolicyRepository` gained a writer when FR-03/FR-04 landed. This
      // suite never writes a policy — but the mock has to satisfy the whole
      // interface, and it is stubbed rather than omitted so that a change
      // making this service write one fails loudly here rather than
      // succeeding quietly against a partial double.
      upsert: vi.fn(),
      findByKey: vi.fn(async (key: string) =>
        key === 'subscription_reminder_window_days'
          ? ({ key, value: 14, updatedAt: new Date() } satisfies Policy)
          : null,
      ),
    };

    // BANK and MOBILE_WALLET both appear because this suite exercises the
    // "renew against a different Money Location than the registered one"
    // path, which crosses money types.
    resolver = {
      resolve: vi.fn(async (role: AccountRole) => {
        if (role === 'BANK') return BANK_GL_ACCOUNT;
        if (role === 'MOBILE_WALLET') return WALLET_GL_ACCOUNT;
        throw new NotFoundError(`No account is bound to the role ${role}`);
      }),
      // Same shape as `resolve`, but null for an unbound role rather than a
      // throw — see `AccountResolver.tryResolve`. New service tests should use
      // `test/helpers/account-resolver-fake.ts` rather than hand-rolling this.
      tryResolve: vi.fn(async (role: AccountRole) => resolver.resolve(role).catch(() => null)),
      resolveForOwner: vi.fn(),
      resolveMany: vi.fn(),
      verifyRolesBound: vi.fn(),
    };

    journalPosting = {
      post: vi.fn(),
      reverse: vi.fn(),
      postWithinTransaction: vi.fn(async (_ctx, input) => {
        postedInputs.push({ entryType: input.entryType, lines: input.lines });
        return {
          id: generateId(),
          entryType: input.entryType,
          referenceNumber: 'JE-2026-000001',
          entryDate: input.entryDate ?? new Date(),
          serverCreatedAt: new Date(),
          createdByFounderId: input.createdByFounderId,
          reason: input.reason ?? null,
          reversalOfEntryId: null,
          sourceEntryId: null,
          sourceType: null,
          sourceId: null,
          isAdjusting: false,
          isClosing: false,
          lines: input.lines.map((l: JournalLineInput) => ({ ...l, id: generateId() })),
        };
      }),
      reverseWithinTransaction: vi.fn(),
    };

    subscriptionUow = {
      runSerializable: async <T>(fn: (ctx: SubscriptionWriteContext) => Promise<T>) =>
        fn({
          journalRepository: {} as never,
          journalLineRepository: {} as never,
          recurringItemRepository: subscriptions,
          recurringItemRenewalRepository: renewals,
        }),
    };

    events = fakeEvents();

    service = new SubscriptionServiceImpl(
      subscriptions,
      accounts,
      resolver,
      moneyAccounts,
      policies,
      journalPosting,
      subscriptionUow,
      events,
    );
  });

  describe('createSubscription', () => {
    it('rejects a blank name', async () => {
      await expect(
        service.createSubscription({
          name: '  ',
          categoryAccountCode: '6200',
          amount: '500.00',
          cycle: 'MONTHLY',
          nextRenewalDate: new Date('2026-08-01'),
          moneyAccountId: MONEY_ACCOUNT.id,
          owningFounderId: 'founder-1',
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects a non-positive amount', async () => {
      await expect(
        service.createSubscription({
          name: 'GitHub',
          categoryAccountCode: '6200',
          amount: '0.00',
          cycle: 'MONTHLY',
          nextRenewalDate: new Date('2026-08-01'),
          moneyAccountId: MONEY_ACCOUNT.id,
          owningFounderId: 'founder-1',
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('registers metadata only — no journal entry is posted', async () => {
      const subscription = await service.createSubscription({
        name: 'GitHub',
        categoryAccountCode: '6200',
        amount: '500.00',
        cycle: 'MONTHLY',
        nextRenewalDate: new Date('2026-08-01'),
        moneyAccountId: MONEY_ACCOUNT.id,
        owningFounderId: 'founder-1',
        createdByFounderId: 'founder-1',
      });

      expect(postedInputs).toHaveLength(0);
      expect(subscription.name).toBe('GitHub');
      expect(subscription.vendorId).toBeNull();
      expect(events.events.map((e) => e.eventType)).toContain('subscription.created');
    });

    it('accepts an optional vendorId', async () => {
      const subscription = await service.createSubscription({
        name: 'Hosting',
        vendorId: 'vendor-1',
        categoryAccountCode: '6200',
        amount: '2000.00',
        cycle: 'YEARLY',
        nextRenewalDate: new Date('2027-01-01'),
        moneyAccountId: MONEY_ACCOUNT.id,
        owningFounderId: 'founder-1',
        createdByFounderId: 'founder-1',
      });
      expect(subscription.vendorId).toBe('vendor-1');
    });
  });

  describe('getSubscription / updateSubscription / archiveSubscription', () => {
    it('throws NotFoundError for an unknown subscription', async () => {
      await expect(service.getSubscription('missing')).rejects.toThrow(NotFoundError);
      await expect(service.updateSubscription('missing', { name: 'X' })).rejects.toThrow(
        NotFoundError,
      );
      await expect(service.archiveSubscription('missing')).rejects.toThrow(NotFoundError);
    });

    it('publishes subscription.updated on a plain edit', async () => {
      const subscription = await service.createSubscription({
        name: 'GitHub',
        categoryAccountCode: '6200',
        amount: '500.00',
        cycle: 'MONTHLY',
        nextRenewalDate: new Date('2026-08-01'),
        moneyAccountId: MONEY_ACCOUNT.id,
        owningFounderId: 'founder-1',
        createdByFounderId: 'founder-1',
      });

      const updated = await service.updateSubscription(subscription.id, { name: 'GitHub Team' });
      expect(updated.name).toBe('GitHub Team');
      expect(events.events.map((e) => e.eventType)).toContain('subscription.updated');
    });

    it('publishes subscription.archived', async () => {
      const subscription = await service.createSubscription({
        name: 'GitHub',
        categoryAccountCode: '6200',
        amount: '500.00',
        cycle: 'MONTHLY',
        nextRenewalDate: new Date('2026-08-01'),
        moneyAccountId: MONEY_ACCOUNT.id,
        owningFounderId: 'founder-1',
        createdByFounderId: 'founder-1',
      });
      await service.archiveSubscription(subscription.id);
      expect(events.events.map((e) => e.eventType)).toContain('subscription.archived');
    });
  });

  describe('markRenewed', () => {
    async function makeSubscription(amount = '500.00') {
      return service.createSubscription({
        name: 'GitHub',
        categoryAccountCode: '6200',
        amount,
        cycle: 'MONTHLY',
        nextRenewalDate: new Date('2026-08-01T00:00:00.000Z'),
        moneyAccountId: MONEY_ACCOUNT.id,
        owningFounderId: 'founder-1',
        createdByFounderId: 'founder-1',
      });
    }

    it('rejects an unknown subscription', async () => {
      await expect(
        service.markRenewed({ recurringItemId: 'missing', createdByFounderId: 'founder-1' }),
      ).rejects.toThrow(NotFoundError);
    });

    it('rejects renewing an archived subscription', async () => {
      const subscription = await makeSubscription();
      await service.archiveSubscription(subscription.id);
      await expect(
        service.markRenewed({
          recurringItemId: subscription.id,
          createdByFounderId: 'founder-1',
        }),
      ).rejects.toThrow(ValidationError);
    });

    it("defaults amount and moneyAccount to the subscription's own registered values", async () => {
      const subscription = await makeSubscription('500.00');
      postedInputs.length = 0;

      await service.markRenewed({
        recurringItemId: subscription.id,
        createdByFounderId: 'founder-1',
      });

      expect(postedInputs).toHaveLength(1);
      const posted = postedInputs[0]!;
      expect(posted.entryType).toBe('EXPENSE');
      expect(posted.lines).toHaveLength(2);
      const moneyLine = posted.lines.find((l) => l.moneyAccountId);
      expect(moneyLine?.moneyAccountId).toBe(MONEY_ACCOUNT.id);
      expect(moneyLine?.credit?.toString()).toBe('500');
    });

    it('allows overriding amount and moneyAccount independently for this renewal', async () => {
      const subscription = await makeSubscription('500.00');
      postedInputs.length = 0;

      await service.markRenewed({
        recurringItemId: subscription.id,
        amount: '650.00',
        moneyAccountId: OTHER_MONEY_ACCOUNT.id,
        createdByFounderId: 'founder-1',
      });

      const moneyLine = postedInputs[0]!.lines.find((l) => l.moneyAccountId);
      expect(moneyLine?.moneyAccountId).toBe(OTHER_MONEY_ACCOUNT.id);
      expect(moneyLine?.credit?.toString()).toBe('650');
    });

    it('advances nextRenewalDate by exactly one cycle from its OWN prior value', async () => {
      const subscription = await makeSubscription();

      const renewed = await service.markRenewed({
        recurringItemId: subscription.id,
        createdByFounderId: 'founder-1',
      });

      expect(renewed.nextRenewalDate.toISOString().slice(0, 10)).toBe('2026-09-01');
    });

    it('creates a renewal history record linked to the journal entry', async () => {
      const subscription = await makeSubscription();

      const renewed = await service.markRenewed({
        recurringItemId: subscription.id,
        createdByFounderId: 'founder-1',
      });
      void renewed;

      const history = await renewals.findByRecurringItem(subscription.id);
      expect(history).toHaveLength(1);
      expect(history[0]!.journalEntryId).toBeTruthy();
      expect(history[0]!.renewalDate.toISOString().slice(0, 10)).toBe('2026-08-01');
      expect(events.events.map((e) => e.eventType)).toContain('subscription.renewalRecorded');
    });
  });

  describe('getReminderWindowDays', () => {
    it('reads the seeded Policy value', async () => {
      expect(await service.getReminderWindowDays()).toBe(14);
    });

    it('falls back to the default when the Policy row is missing', async () => {
      policies.findByKey = vi.fn(async () => null);
      expect(await service.getReminderWindowDays()).toBe(14);
    });
  });
});

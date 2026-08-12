import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { Account, MoneyAccount, MoneyDeposit } from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { ValidationError } from '../../../src/errors/AppError.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import { MoneyDepositServiceImpl } from '../../../src/services/money-deposit-service/money-deposit.service.js';
import type { AccountRepository } from '../../../src/repositories/account-repository/types.js';
import type { MoneyAccountRepository } from '../../../src/repositories/money-account-repository/types.js';
import type {
  MoneyDepositUnitOfWork,
  MoneyDepositWriteContext,
} from '../../../src/repositories/money-deposit-unit-of-work/types.js';
import type {
  JournalLineInput,
  JournalPostingService,
} from '../../../src/services/journal-posting/types.js';

/**
 * Validation/orchestration and the reason-to-GL-account mapping only —
 * the real, database-enforced atomicity between the register row and its
 * journal entry, plus the two-check/equity-change triggers actually
 * accepting these postings, is covered by
 * money-deposit.atomicity.test.ts against the real database.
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

const BANK_GL_ACCOUNT: Account = {
  id: 'account-bank-gl',
  code: '1100',
  name: 'Bank Account(s)',
  type: 'ASSET',
  equitySubtype: null,
  founderId: null,
  archivedAt: null,
  createdAt: new Date(),
};

const PROJECT_REVENUE_ACCOUNT: Account = {
  id: 'account-4100',
  code: '4100',
  name: 'Project Revenue',
  type: 'REVENUE',
  equitySubtype: null,
  founderId: null,
  archivedAt: null,
  createdAt: new Date(),
};

const OTHER_INCOME_ACCOUNT: Account = {
  id: 'account-7200',
  code: '7200',
  name: 'Other Income',
  type: 'OTHER',
  equitySubtype: null,
  founderId: null,
  archivedAt: null,
  createdAt: new Date(),
};

const FOUNDER_LOAN_ACCOUNT: Account = {
  id: 'account-2500',
  code: '2500',
  name: 'Loans from Founders',
  type: 'LIABILITY',
  equitySubtype: null,
  founderId: null,
  archivedAt: null,
  createdAt: new Date(),
};

const FOUNDER_CAPITAL_ACCOUNT: Account = {
  id: 'account-3100',
  code: '3100',
  name: 'Founder Capital — Abul Bashar Maruf',
  type: 'EQUITY',
  equitySubtype: 'CAPITAL',
  founderId: 'founder-1',
  archivedAt: null,
  createdAt: new Date(),
};

const MONEY_ACCOUNT: MoneyAccount = {
  id: 'money-1',
  type: 'BANK',
  name: 'Test Bank',
  archivedAt: null,
  createdAt: new Date(),
};

describe('MoneyDepositServiceImpl', () => {
  let accounts: AccountRepository;
  let moneyAccounts: MoneyAccountRepository;
  let journalPosting: JournalPostingService;
  let moneyDepositUow: MoneyDepositUnitOfWork;
  let events: ReturnType<typeof fakeEvents>;
  let service: MoneyDepositServiceImpl;
  let created: MoneyDeposit[];

  beforeEach(() => {
    created = [];

    accounts = {
      findMany: vi.fn(),
      findByCode: vi.fn(),
      findById: vi.fn(),
      findFirstByFounderAndSubtype: vi.fn(),
      getByCodeOrThrow: vi.fn(async (code: string) => {
        if (code === '1100') return BANK_GL_ACCOUNT;
        if (code === '4100') return PROJECT_REVENUE_ACCOUNT;
        if (code === '7200') return OTHER_INCOME_ACCOUNT;
        if (code === '2500') return FOUNDER_LOAN_ACCOUNT;
        throw new Error(`unexpected code ${code}`);
      }),
      getByIdOrThrow: vi.fn(),
      getFirstByFounderAndSubtypeOrThrow: vi.fn(async (founderId: string, subtype: string) => {
        if (founderId === 'founder-1' && subtype === 'CAPITAL') return FOUNDER_CAPITAL_ACCOUNT;
        throw new Error(`unexpected founder/subtype ${founderId}/${subtype}`);
      }),
    };

    moneyAccounts = {
      create: vi.fn(),
      findMany: vi.fn(),
      findById: vi.fn(async (id: string) => (id === MONEY_ACCOUNT.id ? MONEY_ACCOUNT : null)),
      archive: vi.fn(),
      rename: vi.fn(),
    };

    journalPosting = {
      post: vi.fn(),
      reverse: vi.fn(),
      postWithinTransaction: vi.fn(async (_ctx, input) => ({
        id: generateId(),
        entryType: input.entryType,
        referenceNumber: 'JE-2026-000001',
        entryDate: input.entryDate ?? new Date(),
        serverCreatedAt: new Date(),
        createdByFounderId: input.createdByFounderId,
        reason: input.reason ?? null,
        reversalOfEntryId: null,
        sourceEntryId: null,
        lines: input.lines.map((l: JournalLineInput) => ({ ...l, id: generateId() })),
      })),
      reverseWithinTransaction: vi.fn(),
    };

    moneyDepositUow = {
      runSerializable: async <T>(fn: (ctx: MoneyDepositWriteContext) => Promise<T>) =>
        fn({
          journalRepository: {} as never,
          journalLineRepository: {} as never,
          moneyDepositRepository: {
            create: vi.fn(async (data) => {
              const row: MoneyDeposit = {
                id: data.id,
                date: data.date,
                amount: d(String(data.amount)),
                moneyAccountId: data.moneyAccountId,
                reason: data.reason,
                relatedFounderId: data.relatedFounderId ?? null,
                note: data.note ?? null,
                journalEntryId: data.journalEntryId,
                createdByFounderId: data.createdByFounderId,
                archivedAt: null,
                createdAt: new Date(),
              };
              created.push(row);
              return row;
            }),
            findMany: vi.fn(async () => created),
            findById: vi.fn(async (id: string) => created.find((c) => c.id === id) ?? null),
            archive: vi.fn(),
          },
        }),
    };

    events = fakeEvents();

    service = new MoneyDepositServiceImpl(
      { findMany: vi.fn(async () => created), findById: vi.fn(), archive: vi.fn() } as never,
      accounts,
      moneyAccounts,
      journalPosting,
      moneyDepositUow,
      events,
    );
  });

  it('rejects a non-positive amount', async () => {
    await expect(
      service.createMoneyDeposit({
        amount: '0.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        reason: 'OTHER_INCOME',
        createdByFounderId: 'founder-1',
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('rejects OWNER_CAPITAL without a related founder', async () => {
    await expect(
      service.createMoneyDeposit({
        amount: '100.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        reason: 'OWNER_CAPITAL',
        createdByFounderId: 'founder-1',
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('rejects FOUNDER_LOAN without a related founder', async () => {
    await expect(
      service.createMoneyDeposit({
        amount: '100.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        reason: 'FOUNDER_LOAN',
        createdByFounderId: 'founder-1',
      }),
    ).rejects.toThrow(ValidationError);
  });

  it("OWNER_CAPITAL: posts Dr Money GL / Cr the named founder's own Capital account as CAPITAL_CONTRIBUTION", async () => {
    const deposit = await service.createMoneyDeposit({
      amount: '50000.00',
      moneyAccountId: MONEY_ACCOUNT.id,
      reason: 'OWNER_CAPITAL',
      relatedFounderId: 'founder-1',
      createdByFounderId: 'founder-1',
    });

    expect(deposit.reason).toBe('OWNER_CAPITAL');
    expect(deposit.relatedFounderId).toBe('founder-1');

    const postCall = vi.mocked(journalPosting.postWithinTransaction).mock.calls[0]![1];
    expect(postCall.entryType).toBe('CAPITAL_CONTRIBUTION');
    expect(postCall.lines).toHaveLength(2);
    expect(postCall.lines[0]).toMatchObject({
      accountId: BANK_GL_ACCOUNT.id,
      moneyAccountId: MONEY_ACCOUNT.id,
    });
    expect(postCall.lines[1]).toMatchObject({ accountId: FOUNDER_CAPITAL_ACCOUNT.id });

    const eventTypes = events.events.map((e) => e.eventType);
    expect(eventTypes).toContain('journal.posted');
    expect(eventTypes).toContain('moneyDeposit.created');
  });

  it('CLIENT_PAYMENT: posts Cr Project Revenue (4100) as REVENUE, no related founder needed', async () => {
    const deposit = await service.createMoneyDeposit({
      amount: '10000.00',
      moneyAccountId: MONEY_ACCOUNT.id,
      reason: 'CLIENT_PAYMENT',
      createdByFounderId: 'founder-1',
    });

    expect(deposit.relatedFounderId).toBeNull();

    const postCall = vi.mocked(journalPosting.postWithinTransaction).mock.calls[0]![1];
    expect(postCall.entryType).toBe('REVENUE');
    expect(postCall.lines[1]).toMatchObject({ accountId: PROJECT_REVENUE_ACCOUNT.id });
  });

  it('OTHER_INCOME: posts Cr Other Income (7200) as REVENUE', async () => {
    await service.createMoneyDeposit({
      amount: '500.00',
      moneyAccountId: MONEY_ACCOUNT.id,
      reason: 'OTHER_INCOME',
      createdByFounderId: 'founder-1',
    });

    const postCall = vi.mocked(journalPosting.postWithinTransaction).mock.calls[0]![1];
    expect(postCall.entryType).toBe('REVENUE');
    expect(postCall.lines[1]).toMatchObject({ accountId: OTHER_INCOME_ACCOUNT.id });
  });

  it('FOUNDER_LOAN: posts Cr Loans from Founders (2500) as FOUNDER_LOAN, records which founder lent it', async () => {
    const deposit = await service.createMoneyDeposit({
      amount: '30000.00',
      moneyAccountId: MONEY_ACCOUNT.id,
      reason: 'FOUNDER_LOAN',
      relatedFounderId: 'founder-1',
      note: 'Short-term loan to cover payroll',
      createdByFounderId: 'founder-1',
    });

    expect(deposit.relatedFounderId).toBe('founder-1');

    const postCall = vi.mocked(journalPosting.postWithinTransaction).mock.calls[0]![1];
    expect(postCall.entryType).toBe('FOUNDER_LOAN');
    expect(postCall.lines[1]).toMatchObject({ accountId: FOUNDER_LOAN_ACCOUNT.id });
  });
});

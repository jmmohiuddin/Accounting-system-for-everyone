import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { Account, MoneyAccount, OfficeExpense } from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { ValidationError } from '../../../src/errors/AppError.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import { OfficeExpenseServiceImpl } from '../../../src/services/office-expense-service/office-expense.service.js';
import type { AccountRepository } from '../../../src/repositories/account-repository/types.js';
import type { MoneyAccountRepository } from '../../../src/repositories/money-account-repository/types.js';
import type {
  OfficeExpenseUnitOfWork,
  OfficeExpenseWriteContext,
} from '../../../src/repositories/office-expense-unit-of-work/types.js';
import type {
  JournalLineInput,
  JournalPostingService,
} from '../../../src/services/journal-posting/types.js';

/**
 * Validation/orchestration only — the real, database-enforced atomicity
 * between the register row and its journal entry is covered by
 * office-expense.atomicity.test.ts against the real database.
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

const OFFICE_EXPENSES_ACCOUNT: Account = {
  id: 'account-6900',
  code: '6900',
  name: 'Office Expenses',
  type: 'EXPENSE',
  equitySubtype: null,
  founderId: null,
  archivedAt: null,
  createdAt: new Date(),
};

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

const MONEY_ACCOUNT: MoneyAccount = {
  id: 'money-1',
  type: 'BANK',
  name: 'Test Bank',
  archivedAt: null,
  createdAt: new Date(),
};

describe('OfficeExpenseServiceImpl', () => {
  let accounts: AccountRepository;
  let moneyAccounts: MoneyAccountRepository;
  let journalPosting: JournalPostingService;
  let officeExpenseUow: OfficeExpenseUnitOfWork;
  let events: ReturnType<typeof fakeEvents>;
  let service: OfficeExpenseServiceImpl;
  let created: OfficeExpense[];

  beforeEach(() => {
    created = [];

    accounts = {
      findMany: vi.fn(),
      findByCode: vi.fn(),
      findById: vi.fn(),
      findFirstByFounderAndSubtype: vi.fn(),
      getByCodeOrThrow: vi.fn(async (code: string) => {
        if (code === '6900') return OFFICE_EXPENSES_ACCOUNT;
        if (code === '1100') return BANK_GL_ACCOUNT;
        throw new Error(`unexpected code ${code}`);
      }),
      getByIdOrThrow: vi.fn(),
      getFirstByFounderAndSubtypeOrThrow: vi.fn(),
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

    officeExpenseUow = {
      runSerializable: async <T>(fn: (ctx: OfficeExpenseWriteContext) => Promise<T>) =>
        fn({
          journalRepository: {} as never,
          journalLineRepository: {} as never,
          officeExpenseRepository: {
            create: vi.fn(async (data) => {
              const row: OfficeExpense = {
                id: data.id,
                date: data.date,
                category: data.category,
                description: data.description ?? null,
                amount: d(String(data.amount)),
                moneyAccountId: data.moneyAccountId,
                responsiblePerson: data.responsiblePerson,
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

    service = new OfficeExpenseServiceImpl(
      { findMany: vi.fn(async () => created), findById: vi.fn(), archive: vi.fn() } as never,
      accounts,
      moneyAccounts,
      journalPosting,
      officeExpenseUow,
      events,
    );
  });

  it('rejects a blank category', async () => {
    await expect(
      service.createOfficeExpense({
        category: '   ',
        amount: '100.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        responsiblePerson: 'Maruf',
        createdByFounderId: 'founder-1',
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('rejects a blank responsible person', async () => {
    await expect(
      service.createOfficeExpense({
        category: 'Internet',
        amount: '100.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        responsiblePerson: '  ',
        createdByFounderId: 'founder-1',
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('rejects a non-positive amount', async () => {
    await expect(
      service.createOfficeExpense({
        category: 'Internet',
        amount: '0.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        responsiblePerson: 'Maruf',
        createdByFounderId: 'founder-1',
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('posts Dr 6900 Office Expenses / Cr Money GL, creates the register row linked to the entry, and publishes officeExpense.created', async () => {
    const officeExpense = await service.createOfficeExpense({
      category: 'Internet',
      description: 'Monthly office internet',
      amount: '1500.00',
      moneyAccountId: MONEY_ACCOUNT.id,
      responsiblePerson: 'Maruf',
      createdByFounderId: 'founder-1',
    });

    expect(officeExpense.category).toBe('Internet');
    expect(officeExpense.amount.toFixed(2)).toBe('1500.00');
    expect(officeExpense.journalEntryId).toBeTruthy();

    const postCall = vi.mocked(journalPosting.postWithinTransaction).mock.calls[0]![1];
    expect(postCall.entryType).toBe('EXPENSE');
    expect(postCall.lines).toHaveLength(2);
    expect(postCall.lines[0]).toMatchObject({ accountId: OFFICE_EXPENSES_ACCOUNT.id });

    const eventTypes = events.events.map((e) => e.eventType);
    expect(eventTypes).toContain('journal.posted');
    expect(eventTypes).toContain('officeExpense.created');
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { AccountRole, MoneyAccount, OfficeExpense } from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { ValidationError } from '../../../src/errors/AppError.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import { OfficeExpenseServiceImpl } from '../../../src/services/office-expense-service/office-expense.service.js';
import type { AccountResolver } from '../../../src/services/account-resolver/types.js';
import type { MoneyAccountRepository } from '../../../src/repositories/money-account-repository/types.js';
import { makeAccount } from '../../helpers/account-fixture.js';
import { assertBalanced, lineShape } from '../../helpers/balanced-posting.js';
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

// The codes are incidental here — the service asks for roles now, and
// these two fixtures carry deliberately non-seed codes to prove it: if the
// service ever went back to a code lookup, this suite would fail.
const OFFICE_EXPENSES_ACCOUNT = makeAccount({
  id: 'account-office-expense',
  code: '9001',
  name: 'Office Expenses',
  type: 'EXPENSE',
  systemRole: 'OFFICE_EXPENSE',
});

const BANK_GL_ACCOUNT = makeAccount({
  id: 'account-bank-gl',
  code: '9002',
  name: 'Bank Account(s)',
  type: 'ASSET',
  systemRole: 'BANK',
});

const MONEY_ACCOUNT: MoneyAccount = {
  id: 'money-1',
  type: 'BANK',
  name: 'Test Bank',
  archivedAt: null,
  createdAt: new Date(),
};

describe('OfficeExpenseServiceImpl', () => {
  let resolver: AccountResolver;
  let moneyAccounts: MoneyAccountRepository;
  let journalPosting: JournalPostingService;
  let officeExpenseUow: OfficeExpenseUnitOfWork;
  let events: ReturnType<typeof fakeEvents>;
  let service: OfficeExpenseServiceImpl;
  let created: OfficeExpense[];

  beforeEach(() => {
    created = [];

    resolver = {
      resolve: vi.fn(async (role: AccountRole) => {
        if (role === 'OFFICE_EXPENSE') return OFFICE_EXPENSES_ACCOUNT;
        if (role === 'BANK') return BANK_GL_ACCOUNT;
        throw new Error(`unexpected role ${role}`);
      }),
      // Same shape as `resolve`, but null for an unbound role rather than a
      // throw — see `AccountResolver.tryResolve`. New service tests should use
      // `test/helpers/account-resolver-fake.ts` rather than hand-rolling this.
      tryResolve: vi.fn(async (role: AccountRole) => resolver.resolve(role).catch(() => null)),
      resolveForOwner: vi.fn(),
      resolveMany: vi.fn(),
      verifyRolesBound: vi.fn(),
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
      postWithinTransaction: vi.fn(async (_ctx, input) => {
        // The real JournalPostingService (and Trigger 1 behind it) rejects
        // an unbalanced entry; this fake accepted anything, so an
        // unbalanced posting rule was invisible across this whole suite.
        // Checked for EVERY entry, not only the ones a test inspects.
        assertBalanced(input.lines);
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
      resolver,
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

  it('posts Dr Office Expenses / Cr Money GL, creates the register row linked to the entry, and publishes officeExpense.created', async () => {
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

    // R-06, hand-computed. Paying an office bill of 1,500.00 raises an
    // expense and takes the money out of the bank:
    //   Dr Office Expenses  1,500.00
    //     Cr Bank            1,500.00   (tagged to Money Location money-1)
    //   debits 1,500.00 = credits 1,500.00
    //
    // This assertion used to be `toHaveLength(2)` plus a `toMatchObject`
    // on `lines[0].accountId` — which a debit/credit SWAP passes, as does
    // a wrong amount, as does dropping the `moneyAccountId` tag that BR-19's
    // cash-floor check depends on. All three are now caught.
    expect(lineShape(postCall.lines)).toEqual([
      {
        accountId: OFFICE_EXPENSES_ACCOUNT.id,
        debit: '1500.00',
        credit: null,
        moneyAccountId: null,
      },
      {
        accountId: BANK_GL_ACCOUNT.id,
        debit: null,
        credit: '1500.00',
        moneyAccountId: MONEY_ACCOUNT.id,
      },
    ]);

    const eventTypes = events.events.map((e) => e.eventType);
    expect(eventTypes).toContain('journal.posted');
    expect(eventTypes).toContain('officeExpense.created');
  });

  it('the money line always carries its Money Location tag (BR-19 depends on it)', async () => {
    // Separated from the posting-shape test above because it is a different
    // claim: BR-19's cash floor is computed from journal lines tagged with a
    // moneyAccountId, so an untagged credit would post a "successful"
    // expense that no cash-floor check can ever see.
    await service.createOfficeExpense({
      category: 'Stationery',
      amount: '250.50',
      moneyAccountId: MONEY_ACCOUNT.id,
      responsiblePerson: 'Maruf',
      createdByFounderId: 'founder-1',
    });

    const postCall = vi.mocked(journalPosting.postWithinTransaction).mock.calls[0]![1];
    const tagged = postCall.lines.filter((line) => line.moneyAccountId !== undefined);
    // Exactly one line touches money, and it is the CREDIT — cash leaving.
    expect(lineShape(tagged)).toEqual([
      {
        accountId: BANK_GL_ACCOUNT.id,
        debit: null,
        credit: '250.50',
        moneyAccountId: MONEY_ACCOUNT.id,
      },
    ]);
  });
});

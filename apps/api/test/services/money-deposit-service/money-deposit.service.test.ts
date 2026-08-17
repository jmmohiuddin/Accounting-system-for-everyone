import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { AccountRole, MoneyAccount, MoneyDeposit } from '@prisma/client';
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
import type { AccountResolver } from '../../../src/services/account-resolver/types.js';
import { makeAccount } from '../../helpers/account-fixture.js';
import { fakeAccountWrites } from '../../helpers/account-repository-fake.js';
import { assertBalanced, lineShape } from '../../helpers/balanced-posting.js';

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

// Codes here are deliberately NOT the seeded ones: the reason-to-account
// mapping this suite exists to pin down is expressed in roles now, so the
// mapping must hold whatever a business numbers its chart (R-11). The
// founder capital account is the exception — it is still found by founder
// + equity subtype, not by role, so it keeps its real shape.
const BANK_GL_ACCOUNT = makeAccount({
  id: 'account-bank-gl',
  code: '9301',
  name: 'Bank Account(s)',
  type: 'ASSET',
  systemRole: 'BANK',
});

const PROJECT_REVENUE_ACCOUNT = makeAccount({
  id: 'account-sales-revenue',
  code: '9302',
  name: 'Project Revenue',
  type: 'REVENUE',
  systemRole: 'SALES_REVENUE',
});

const OTHER_INCOME_ACCOUNT = makeAccount({
  id: 'account-other-income',
  code: '9303',
  name: 'Other Income',
  // REVENUE, matching the seeded chart (TRD §4.3). Money added to the
  // business that is not a client payment is still income of the period,
  // and the period close sweeps income BY TYPE.
  type: 'REVENUE',
  systemRole: 'OTHER_INCOME',
});

const FOUNDER_LOAN_ACCOUNT = makeAccount({
  id: 'account-notes-payable',
  code: '9304',
  name: 'Loans from Founders',
  type: 'LIABILITY',
  systemRole: 'NOTES_PAYABLE',
});

const FOUNDER_CAPITAL_ACCOUNT = makeAccount({
  id: 'account-3100',
  code: '3100',
  name: 'Founder Capital — Abul Bashar Maruf',
  type: 'EQUITY',
  equitySubtype: 'CAPITAL',
  founderId: 'founder-1',
});

const MONEY_ACCOUNT: MoneyAccount = {
  id: 'money-1',
  type: 'BANK',
  name: 'Test Bank',
  archivedAt: null,
  createdAt: new Date(),
};

describe('MoneyDepositServiceImpl', () => {
  let accounts: AccountRepository;
  let resolver: AccountResolver;
  let moneyAccounts: MoneyAccountRepository;
  let journalPosting: JournalPostingService;
  let moneyDepositUow: MoneyDepositUnitOfWork;
  let events: ReturnType<typeof fakeEvents>;
  let service: MoneyDepositServiceImpl;
  let created: MoneyDeposit[];

  beforeEach(() => {
    created = [];

    // The repository now serves only the per-founder equity lookup; every
    // business-wide account the engine needs comes from the resolver below.
    accounts = {
      findMany: vi.fn(),
      findByCode: vi.fn(),
      findById: vi.fn(),
      ...fakeAccountWrites(),
      findFirstByFounderAndSubtype: vi.fn(),
      findBySystemRole: vi.fn(),
      findAllWithSystemRole: vi.fn(),
      getByCodeOrThrow: vi.fn(),
      getByIdOrThrow: vi.fn(),
      getFirstByFounderAndSubtypeOrThrow: vi.fn(async (founderId: string, subtype: string) => {
        if (founderId === 'founder-1' && subtype === 'CAPITAL') return FOUNDER_CAPITAL_ACCOUNT;
        throw new Error(`unexpected founder/subtype ${founderId}/${subtype}`);
      }),
    };

    resolver = {
      resolve: vi.fn(async (role: AccountRole) => {
        if (role === 'BANK') return BANK_GL_ACCOUNT;
        if (role === 'SALES_REVENUE') return PROJECT_REVENUE_ACCOUNT;
        if (role === 'OTHER_INCOME') return OTHER_INCOME_ACCOUNT;
        if (role === 'NOTES_PAYABLE') return FOUNDER_LOAN_ACCOUNT;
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
      resolver,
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
    // The WHOLE line array, with sides and amounts. The previous version
    // asserted only the two account ids, so a debit/credit swap — the worst
    // posting bug there is — passed it, as did a wrong amount.
    expect(lineShape(postCall.lines)).toEqual([
      {
        accountId: BANK_GL_ACCOUNT.id,
        debit: '50000.00',
        credit: null,
        moneyAccountId: MONEY_ACCOUNT.id,
      },
      {
        accountId: FOUNDER_CAPITAL_ACCOUNT.id,
        debit: null,
        credit: '50000.00',
        moneyAccountId: null,
      },
    ]);
    assertBalanced(postCall.lines);
    // 3100 is the founder's OWN capital account, so the line has to name
    // them. Without this the trial balance still shows the 50,000 while
    // every owner-scoped read omits it, and the owner's capital reads low.
    expect(postCall.lines[1]!.founderId).toBe('founder-1');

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
    expect(lineShape(postCall.lines)).toEqual([
      {
        accountId: BANK_GL_ACCOUNT.id,
        debit: '10000.00',
        credit: null,
        moneyAccountId: MONEY_ACCOUNT.id,
      },
      {
        accountId: PROJECT_REVENUE_ACCOUNT.id,
        debit: null,
        credit: '10000.00',
        moneyAccountId: null,
      },
    ]);
    assertBalanced(postCall.lines);
    // Business-wide account: tagging an owner here would make an
    // account-scoped and an owner-scoped read of this posting disagree.
    expect(postCall.lines[1]!.founderId).toBeUndefined();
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
    expect(lineShape(postCall.lines)).toEqual([
      {
        accountId: BANK_GL_ACCOUNT.id,
        debit: '500.00',
        credit: null,
        moneyAccountId: MONEY_ACCOUNT.id,
      },
      { accountId: OTHER_INCOME_ACCOUNT.id, debit: null, credit: '500.00', moneyAccountId: null },
    ]);
    assertBalanced(postCall.lines);
    // Business-wide account: tagging an owner here would make an
    // account-scoped and an owner-scoped read of this posting disagree.
    expect(postCall.lines[1]!.founderId).toBeUndefined();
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
    expect(lineShape(postCall.lines)).toEqual([
      {
        accountId: BANK_GL_ACCOUNT.id,
        debit: '30000.00',
        credit: null,
        moneyAccountId: MONEY_ACCOUNT.id,
      },
      { accountId: FOUNDER_LOAN_ACCOUNT.id, debit: null, credit: '30000.00', moneyAccountId: null },
    ]);
    assertBalanced(postCall.lines);
    // Business-wide account: tagging an owner here would make an
    // account-scoped and an owner-scoped read of this posting disagree.
    expect(postCall.lines[1]!.founderId).toBeUndefined();
  });
});

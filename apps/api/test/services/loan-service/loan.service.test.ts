import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { AccountRole, Loan, LoanSchedule, MoneyAccount } from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { NotFoundError, ValidationError } from '../../../src/errors/AppError.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';
import { LoanServiceImpl } from '../../../src/services/loan-service/loan.service.js';
import type { AccountResolver } from '../../../src/services/account-resolver/types.js';
import type { LoanRepository } from '../../../src/repositories/loan-repository/types.js';
import type {
  LoanScheduleRepository,
  MarkAccruedData,
} from '../../../src/repositories/loan-schedule-repository/types.js';
import type { MoneyAccountRepository } from '../../../src/repositories/money-account-repository/types.js';
import type {
  LoanUnitOfWork,
  LoanWriteContext,
} from '../../../src/repositories/loan-unit-of-work/types.js';
import type {
  JournalLineInput,
  JournalPostingService,
  PostJournalEntryInput,
} from '../../../src/services/journal-posting/types.js';
import { makeAccount } from '../../helpers/account-fixture.js';

/**
 * The Loan register's posting rules and orchestration, with every
 * ledger-writing dependency faked -- this suite proves the SERVICE emits
 * the exact debits and credits Document 1 §3.1/§3.2 specifies (R-06) and
 * that a period can never accrue twice (TR-JOB-01). That the ledger itself
 * accepts them is loan.scenario.test.ts's job, against a real database.
 */

function d(value: string | number | Prisma.Decimal): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

function utc(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

class FakeLoanRepo implements LoanRepository {
  rows = new Map<string, Loan>();
  async create(data: Parameters<LoanRepository['create']>[0]): Promise<Loan> {
    const row: Loan = {
      id: data.id,
      lenderName: data.lenderName,
      principal: d(data.principal as string),
      interestRate: d(data.interestRate as string),
      startDate: data.startDate,
      termMonths: data.termMonths,
      notesPayableAccountId: data.notesPayableAccountId,
      interestExpenseAccountId: data.interestExpenseAccountId,
      interestPayableAccountId: data.interestPayableAccountId,
      drawdownJournalEntryId: data.drawdownJournalEntryId,
      createdByFounderId: data.createdByFounderId,
      archivedAt: null,
      createdAt: new Date(),
    };
    this.rows.set(row.id, row);
    return row;
  }
  async findMany(filter: Parameters<LoanRepository['findMany']>[0] = {}) {
    return [...this.rows.values()].filter((l) => filter.includeArchived || !l.archivedAt);
  }
  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }
  async archive(id: string) {
    const row = this.rows.get(id)!;
    this.rows.set(id, { ...row, archivedAt: new Date() });
  }
}

class FakeLoanScheduleRepo implements LoanScheduleRepository {
  rows: LoanSchedule[] = [];
  async createMany(rows: Parameters<LoanScheduleRepository['createMany']>[0]) {
    for (const row of rows) {
      this.rows.push({
        id: row.id,
        loanId: row.loanId,
        periodNumber: row.periodNumber,
        dueDate: row.dueDate,
        principalPortion: d(row.principalPortion as Prisma.Decimal),
        interestPortion: d(row.interestPortion as Prisma.Decimal),
        closingBalance: d(row.closingBalance as Prisma.Decimal),
        status: 'SCHEDULED',
        journalEntryId: null,
        postedAt: null,
        createdAt: new Date(),
      });
    }
  }
  async findByLoanId(loanId: string) {
    return this.rows
      .filter((r) => r.loanId === loanId)
      .sort((a, b) => a.periodNumber - b.periodNumber);
  }
  private unaccrued(loanId: string, onOrBefore: Date) {
    return this.rows
      .filter(
        (r) =>
          r.loanId === loanId &&
          r.status === 'SCHEDULED' &&
          r.journalEntryId === null &&
          r.dueDate <= onOrBefore,
      )
      .sort((a, b) => a.periodNumber - b.periodNumber);
  }
  async findEarliestUnaccrued(loanId: string, onOrBefore: Date) {
    return this.unaccrued(loanId, onOrBefore)[0] ?? null;
  }
  async countUnaccrued(loanId: string, onOrBefore: Date) {
    return this.unaccrued(loanId, onOrBefore).length;
  }
  async markAccrued(id: string, data: MarkAccruedData) {
    const row = this.rows.find((r) => r.id === id);
    // Mirrors the repository's conditional UPDATE exactly: a row that
    // already carries an entry id never matches.
    if (!row || row.journalEntryId !== null) return false;
    row.journalEntryId = data.journalEntryId;
    row.postedAt = data.postedAt;
    row.status = 'POSTED';
    return true;
  }
  async markSkipped(id: string) {
    const row = this.rows.find((r) => r.id === id);
    if (!row || row.journalEntryId !== null) return false;
    row.status = 'SKIPPED';
    return true;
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

// Codes are deliberately NOT the seeded ones: every account here is found
// by semantic role (R-11), so a code can be anything and everything must
// still work. If a code lookup ever creeps in, this suite fails.
const NOTES_PAYABLE = makeAccount({
  id: 'account-notes-payable',
  code: '9201',
  name: 'Notes Payable',
  type: 'LIABILITY',
  systemRole: 'NOTES_PAYABLE',
});
const INTEREST_EXPENSE = makeAccount({
  id: 'account-interest-expense',
  code: '9202',
  name: 'Interest Expense',
  type: 'EXPENSE',
  systemRole: 'INTEREST_EXPENSE',
});
const INTEREST_PAYABLE = makeAccount({
  id: 'account-interest-payable',
  code: '9203',
  name: 'Interest Payable',
  type: 'LIABILITY',
  systemRole: 'INTEREST_PAYABLE',
});
const BANK_GL = makeAccount({
  id: 'account-bank-gl',
  code: '9204',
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

const FOUNDER_ID = 'founder-1';

describe('LoanServiceImpl', () => {
  let loans: FakeLoanRepo;
  let schedules: FakeLoanScheduleRepo;
  let resolver: AccountResolver;
  let moneyAccounts: MoneyAccountRepository;
  let journalPosting: JournalPostingService;
  let loanUow: LoanUnitOfWork;
  let events: ReturnType<typeof fakeEvents>;
  let service: LoanServiceImpl;
  let posted: PostJournalEntryInput[];

  beforeEach(() => {
    loans = new FakeLoanRepo();
    schedules = new FakeLoanScheduleRepo();
    posted = [];

    resolver = {
      resolve: vi.fn(async (role: AccountRole) => {
        if (role === 'BANK') return BANK_GL;
        if (role === 'NOTES_PAYABLE') return NOTES_PAYABLE;
        if (role === 'INTEREST_EXPENSE') return INTEREST_EXPENSE;
        if (role === 'INTEREST_PAYABLE') return INTEREST_PAYABLE;
        throw new NotFoundError(`No account is bound to the role ${role}`);
      }),
      // Same shape as `resolve`, but null for an unbound role rather than a
      // throw — see `AccountResolver.tryResolve`. New service tests should use
      // `test/helpers/account-resolver-fake.ts` rather than hand-rolling this.
      tryResolve: vi.fn(async (role: AccountRole) => resolver.resolve(role).catch(() => null)),
      resolveForOwner: vi.fn(),
      resolveMany: vi.fn(async (roles: AccountRole[]) => {
        const map = new Map();
        for (const role of roles) map.set(role, await resolver.resolve(role));
        return map;
      }),
      verifyRolesBound: vi.fn(),
    };

    moneyAccounts = {
      create: vi.fn(),
      findMany: vi.fn(),
      findById: vi.fn(async (id: string) => (id === MONEY_ACCOUNT.id ? MONEY_ACCOUNT : null)),
      archive: vi.fn(),
      rename: vi.fn(),
    };

    const record = async (input: PostJournalEntryInput) => {
      posted.push(input);
      return {
        id: generateId(),
        entryType: input.entryType,
        referenceNumber: `JE-2026-${String(posted.length).padStart(6, '0')}`,
        entryDate: input.entryDate ?? new Date(),
        serverCreatedAt: new Date(),
        createdByFounderId: input.createdByFounderId,
        reason: input.reason ?? null,
        reversalOfEntryId: null,
        sourceEntryId: null,
        sourceType: input.sourceType ?? null,
        sourceId: input.sourceId ?? null,
        isAdjusting: input.isAdjusting ?? false,
        isClosing: false,
        lines: input.lines.map((l: JournalLineInput) => ({ ...l, id: generateId() })),
      };
    };

    journalPosting = {
      post: vi.fn(async (input) => record(input) as never),
      reverse: vi.fn(),
      postWithinTransaction: vi.fn(async (_ctx, input) => record(input) as never),
      reverseWithinTransaction: vi.fn(),
    };

    loanUow = {
      runSerializable: async <T>(fn: (ctx: LoanWriteContext) => Promise<T>) =>
        fn({
          journalRepository: {} as never,
          journalLineRepository: {} as never,
          loanRepository: loans,
          loanScheduleRepository: schedules,
        }),
    };

    events = fakeEvents();

    service = new LoanServiceImpl(
      loans,
      schedules,
      resolver,
      moneyAccounts,
      journalPosting,
      loanUow,
      events,
    );
  });

  /** The worked loan used throughout: 500,000.00 at 9% p.a. over 18 months
   * from 31 Jan 2026 -- see schedule.test.ts for the hand arithmetic. */
  async function drawDown() {
    return service.createLoan({
      lenderName: 'Prime Bank',
      principal: '500000.00',
      interestRate: '0.09',
      startDate: utc('2026-01-31'),
      termMonths: 18,
      moneyAccountId: MONEY_ACCOUNT.id,
      createdByFounderId: FOUNDER_ID,
    });
  }

  describe('createLoan — "I took out a loan": Dr Money location, Cr Notes Payable', () => {
    it('posts exactly two lines, at the full principal, and nothing else', async () => {
      await drawDown();

      expect(posted).toHaveLength(1);
      const entry = posted[0]!;
      expect(entry.entryType).toBe('FOUNDER_LOAN');
      expect(entry.entryDate).toEqual(utc('2026-01-31'));
      expect(entry.isAdjusting).toBeUndefined();
      expect(entry.lines).toHaveLength(2);

      const debit = entry.lines.find((l) => l.debit)!;
      expect(debit.accountId).toBe(BANK_GL.id);
      expect(d(debit.debit!).toFixed(2)).toBe('500000.00');
      expect(debit.moneyAccountId).toBe(MONEY_ACCOUNT.id);

      const credit = entry.lines.find((l) => l.credit)!;
      expect(credit.accountId).toBe(NOTES_PAYABLE.id);
      expect(d(credit.credit!).toFixed(2)).toBe('500000.00');
      // The money location is named on the money line only -- Notes Payable
      // is a GL account, not a place money sits.
      expect(credit.moneyAccountId).toBeUndefined();
    });

    it('names the loan as the entry origin (FR-46)', async () => {
      const { loan } = await drawDown();
      expect(posted[0]!.sourceType).toBe('LOAN');
      expect(posted[0]!.sourceId).toBe(loan.id);
    });

    it('writes the full schedule in the same call, linked to the drawdown entry', async () => {
      const { loan, schedule } = await drawDown();

      expect(schedule).toHaveLength(18);
      expect(loan.drawdownJournalEntryId).toBeTruthy();
      expect(schedule.every((row) => row.loanId === loan.id)).toBe(true);
      expect(schedule.every((row) => row.status === 'SCHEDULED')).toBe(true);
      expect(schedule.at(-1)!.closingBalance.toFixed(2)).toBe('0.00');
    });

    it('pins the three role-resolved accounts onto the loan row', async () => {
      const { loan } = await drawDown();
      expect(loan.notesPayableAccountId).toBe(NOTES_PAYABLE.id);
      expect(loan.interestExpenseAccountId).toBe(INTEREST_EXPENSE.id);
      expect(loan.interestPayableAccountId).toBe(INTEREST_PAYABLE.id);
    });

    it('republishes journal.posted so the rest of the system sees the entry', async () => {
      await drawDown();
      expect(events.events.map((e) => e.eventType)).toContain('journal.posted');
    });

    it('rejects input that could never produce a schedule', async () => {
      const base = {
        lenderName: 'Prime Bank',
        principal: '500000.00',
        interestRate: '0.09',
        startDate: utc('2026-01-31'),
        termMonths: 18,
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: FOUNDER_ID,
      };
      await expect(service.createLoan({ ...base, lenderName: '  ' })).rejects.toThrow(
        ValidationError,
      );
      await expect(service.createLoan({ ...base, principal: '0.00' })).rejects.toThrow(
        ValidationError,
      );
      await expect(service.createLoan({ ...base, termMonths: 0 })).rejects.toThrow(ValidationError);
      await expect(service.createLoan({ ...base, interestRate: '-0.01' })).rejects.toThrow(
        ValidationError,
      );
      expect(posted).toHaveLength(0);
    });

    it('rejects an unknown Money Location before posting anything', async () => {
      await expect(
        service.createLoan({
          lenderName: 'Prime Bank',
          principal: '500000.00',
          interestRate: '0.09',
          startDate: utc('2026-01-31'),
          termMonths: 18,
          moneyAccountId: 'not-a-money-account',
          createdByFounderId: FOUNDER_ID,
        }),
      ).rejects.toThrow(NotFoundError);
      expect(posted).toHaveLength(0);
    });
  });

  describe('accrueInterest — "interest accrued this period": Dr Interest Expense, Cr Interest Payable', () => {
    it("posts exactly one period's interest, as an adjusting entry dated the due date", async () => {
      const { loan } = await drawDown();
      posted.length = 0;

      const result = await service.accrueInterest(loan.id, utc('2026-02-28'));

      expect(posted).toHaveLength(1);
      const entry = posted[0]!;
      expect(entry.entryType).toBe('EXPENSE');
      expect(entry.isAdjusting).toBe(true);
      expect(entry.entryDate).toEqual(utc('2026-02-28'));
      expect(entry.sourceType).toBe('LOAN');
      expect(entry.sourceId).toBe(loan.id);
      expect(entry.lines).toHaveLength(2);

      // 500,000 x 0.09 x 18/12 = 67,500.00 total, / 18 = 3,750.00 a month.
      const debit = entry.lines.find((l) => l.debit)!;
      expect(debit.accountId).toBe(INTEREST_EXPENSE.id);
      expect(d(debit.debit!).toFixed(2)).toBe('3750.00');
      const credit = entry.lines.find((l) => l.credit)!;
      expect(credit.accountId).toBe(INTEREST_PAYABLE.id);
      expect(d(credit.credit!).toFixed(2)).toBe('3750.00');

      // No money line anywhere: an accrual moves no cash. That is the whole
      // point of AC-089.
      expect(entry.lines.some((l) => l.moneyAccountId)).toBe(false);

      expect(result.accrued!.periodNumber).toBe(1);
      expect(result.accrued!.status).toBe('POSTED');
      expect(result.accrued!.journalEntryId).toBeTruthy();
      expect(result.remaining).toBe(0);
    });

    it('NEVER posts the same period twice (TR-JOB-01)', async () => {
      const { loan } = await drawDown();
      posted.length = 0;

      const first = await service.accrueInterest(loan.id, utc('2026-02-28'));
      const second = await service.accrueInterest(loan.id, utc('2026-02-28'));

      // One call, one entry. The second call finds nothing left to do and
      // says so, rather than failing -- a job that retries must be safe.
      expect(posted).toHaveLength(1);
      expect(first.accrued).not.toBeNull();
      expect(second.accrued).toBeNull();
      expect(second.remaining).toBe(0);

      // And the schedule row still names exactly the one entry it posted.
      const rows = await schedules.findByLoanId(loan.id);
      expect(rows[0]!.journalEntryId).toBe(first.accrued!.journalEntryId);
      expect(rows.filter((r) => r.journalEntryId !== null)).toHaveLength(1);
    });

    it('walks a backlog forward one period per call, oldest first', async () => {
      const { loan } = await drawDown();
      posted.length = 0;

      // Three periods are due by 30 Apr 2026 and none has accrued.
      const first = await service.accrueInterest(loan.id, utc('2026-04-30'));
      expect(first.accrued!.periodNumber).toBe(1);
      expect(first.remaining).toBe(2);

      const second = await service.accrueInterest(loan.id, utc('2026-04-30'));
      expect(second.accrued!.periodNumber).toBe(2);
      expect(second.remaining).toBe(1);

      const third = await service.accrueInterest(loan.id, utc('2026-04-30'));
      expect(third.accrued!.periodNumber).toBe(3);
      expect(third.remaining).toBe(0);

      const fourth = await service.accrueInterest(loan.id, utc('2026-04-30'));
      expect(fourth.accrued).toBeNull();
      expect(posted).toHaveLength(3);
      expect(posted.map((e) => e.entryDate)).toEqual([
        utc('2026-02-28'),
        utc('2026-03-31'),
        utc('2026-04-30'),
      ]);
    });

    it('accrues nothing for a period that has not fallen due yet', async () => {
      const { loan } = await drawDown();
      posted.length = 0;

      const result = await service.accrueInterest(loan.id, utc('2026-02-27'));
      expect(result.accrued).toBeNull();
      expect(result.remaining).toBe(0);
      expect(posted).toHaveLength(0);
    });

    it('closes a zero-interest period as SKIPPED rather than posting an empty entry', async () => {
      const { loan } = await service.createLoan({
        lenderName: 'Interest-free lender',
        principal: '12000.00',
        interestRate: '0',
        startDate: utc('2026-01-01'),
        termMonths: 12,
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: FOUNDER_ID,
      });
      posted.length = 0;

      const result = await service.accrueInterest(loan.id, utc('2026-02-01'));
      expect(posted).toHaveLength(0);
      expect(result.accrued!.status).toBe('SKIPPED');
      expect(result.accrued!.journalEntryId).toBeNull();
      // Progress was still made: the job does not retry this period forever.
      expect(result.remaining).toBe(0);
    });

    it('rejects an unknown loan', async () => {
      await expect(service.accrueInterest('missing', utc('2026-02-28'))).rejects.toThrow(
        NotFoundError,
      );
    });
  });

  describe('recordRepayment — "I repaid loan principal" and "I paid accrued interest"', () => {
    it('posts Dr Notes Payable + Dr Interest Payable against ONE credit to the money location', async () => {
      const { loan } = await drawDown();
      posted.length = 0;

      await service.recordRepayment({
        loanId: loan.id,
        principalAmount: '27777.77',
        interestAmount: '3750.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        entryDate: utc('2026-02-28'),
        createdByFounderId: FOUNDER_ID,
      });

      expect(posted).toHaveLength(1);
      const entry = posted[0]!;
      expect(entry.entryType).toBe('FOUNDER_LOAN_REPAYMENT');
      expect(entry.lines).toHaveLength(3);

      const principalLine = entry.lines.find((l) => l.accountId === NOTES_PAYABLE.id)!;
      expect(d(principalLine.debit!).toFixed(2)).toBe('27777.77');
      const interestLine = entry.lines.find((l) => l.accountId === INTEREST_PAYABLE.id)!;
      expect(d(interestLine.debit!).toFixed(2)).toBe('3750.00');
      const moneyLine = entry.lines.find((l) => l.accountId === BANK_GL.id)!;
      expect(d(moneyLine.credit!).toFixed(2)).toBe('31527.77');
      expect(moneyLine.moneyAccountId).toBe(MONEY_ACCOUNT.id);

      // No expense line: the interest was expensed when it ACCRUED. Paying
      // it settles a liability, and repaying principal is not a cost at all.
      expect(entry.lines.some((l) => l.accountId === INTEREST_EXPENSE.id)).toBe(false);
    });

    it('posts a principal-only repayment as two lines', async () => {
      const { loan } = await drawDown();
      posted.length = 0;

      await service.recordRepayment({
        loanId: loan.id,
        principalAmount: '27777.77',
        interestAmount: '0.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: FOUNDER_ID,
      });

      const entry = posted[0]!;
      expect(entry.lines).toHaveLength(2);
      expect(entry.lines.some((l) => l.accountId === INTEREST_PAYABLE.id)).toBe(false);
      expect(d(entry.lines.find((l) => l.accountId === BANK_GL.id)!.credit!).toFixed(2)).toBe(
        '27777.77',
      );
    });

    it('posts an interest-only repayment as two lines', async () => {
      const { loan } = await drawDown();
      posted.length = 0;

      await service.recordRepayment({
        loanId: loan.id,
        principalAmount: '0.00',
        interestAmount: '3750.00',
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: FOUNDER_ID,
      });

      const entry = posted[0]!;
      expect(entry.lines).toHaveLength(2);
      expect(entry.lines.some((l) => l.accountId === NOTES_PAYABLE.id)).toBe(false);
      expect(d(entry.lines.find((l) => l.accountId === BANK_GL.id)!.credit!).toFixed(2)).toBe(
        '3750.00',
      );
    });

    it('rejects a repayment of nothing, a negative amount, or more principal than was ever borrowed', async () => {
      const { loan } = await drawDown();
      const base = {
        loanId: loan.id,
        moneyAccountId: MONEY_ACCOUNT.id,
        createdByFounderId: FOUNDER_ID,
      };
      posted.length = 0;

      await expect(
        service.recordRepayment({ ...base, principalAmount: '0.00', interestAmount: '0.00' }),
      ).rejects.toThrow(ValidationError);
      await expect(
        service.recordRepayment({ ...base, principalAmount: '-1.00', interestAmount: '0.00' }),
      ).rejects.toThrow(ValidationError);
      await expect(
        service.recordRepayment({ ...base, principalAmount: '500000.01', interestAmount: '0.00' }),
      ).rejects.toThrow(ValidationError);
      expect(posted).toHaveLength(0);
    });

    it('rejects an unknown loan', async () => {
      await expect(
        service.recordRepayment({
          loanId: 'missing',
          principalAmount: '100.00',
          interestAmount: '0.00',
          moneyAccountId: MONEY_ACCOUNT.id,
          createdByFounderId: FOUNDER_ID,
        }),
      ).rejects.toThrow(NotFoundError);
    });
  });

  describe('getCurrentLongTermSplit (F-42, AC-154)', () => {
    it('splits at a mid-life date with both portions non-zero', async () => {
      const { loan } = await drawDown();
      const split = await service.getCurrentLongTermSplit(loan.id, utc('2026-06-30'));
      expect(split.currentPortion.toFixed(2)).toBe('333333.24');
      expect(split.longTermPortion.toFixed(2)).toBe('27777.91');
      expect(split.currentPortion.plus(split.longTermPortion).toFixed(2)).toBe('361111.15');
    });

    it('reports long-term as exactly 0.00 inside the final twelve months', async () => {
      const { loan } = await drawDown();
      const split = await service.getCurrentLongTermSplit(loan.id, utc('2026-12-31'));
      expect(split.currentPortion.toFixed(2)).toBe('194444.53');
      expect(split.longTermPortion.toFixed(2)).toBe('0.00');
    });

    it('rejects an unknown loan', async () => {
      await expect(service.getCurrentLongTermSplit('missing', utc('2026-06-30'))).rejects.toThrow(
        NotFoundError,
      );
    });
  });

  describe('getLoan / listLoans / archiveLoan', () => {
    it('returns the loan with its schedule, and hides it once archived', async () => {
      const { loan } = await drawDown();

      const fetched = await service.getLoan(loan.id);
      expect(fetched.schedule).toHaveLength(18);
      expect(await service.listLoans()).toHaveLength(1);

      await service.archiveLoan(loan.id);
      expect(await service.listLoans()).toHaveLength(0);
      expect(await service.listLoans({ includeArchived: true })).toHaveLength(1);
    });

    it('throws NotFoundError for an unknown loan', async () => {
      await expect(service.getLoan('missing')).rejects.toThrow(NotFoundError);
      await expect(service.archiveLoan('missing')).rejects.toThrow(NotFoundError);
    });
  });
});

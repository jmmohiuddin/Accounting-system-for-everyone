import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { AppError } from '../../../src/errors/AppError.js';
import { PrismaAccountRepository } from '../../../src/repositories/account-repository/account.repository.js';
import { PrismaJournalRepository } from '../../../src/repositories/journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../../../src/repositories/journal-line-repository/journal-line.repository.js';
import { PrismaJournalUnitOfWork } from '../../../src/repositories/journal-unit-of-work/journal-unit-of-work.js';
import { PrismaMoneyAccountRepository } from '../../../src/repositories/money-account-repository/money-account.repository.js';
import { PrismaLoanRepository } from '../../../src/repositories/loan-repository/loan.repository.js';
import { PrismaLoanScheduleRepository } from '../../../src/repositories/loan-schedule-repository/loan-schedule.repository.js';
import { PrismaLoanUnitOfWork } from '../../../src/repositories/loan-unit-of-work/loan-unit-of-work.js';
import type {
  LoanUnitOfWork,
  LoanWriteContext,
} from '../../../src/repositories/loan-unit-of-work/types.js';
import type { LoanRepository } from '../../../src/repositories/loan-repository/types.js';
import { AccountResolverImpl } from '../../../src/services/account-resolver/account-resolver.service.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { LoanServiceImpl } from '../../../src/services/loan-service/loan.service.js';
import {
  createTestMoneyAccount,
  getSeededAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';
import { txAsClient } from '../../helpers/tx-as-client.js';

/**
 * Scenario S-13 (Document 3): loan drawdown, monthly interest accrual,
 * repayment, and the current-vs-long-term split -- end to end against a
 * real PostgreSQL, with every figure hand-computed below and every one of
 * the six integrity triggers live.
 *
 * ── The worked loan ─────────────────────────────────────────────────────
 *
 *   BDT 500,000.00 from Prime Bank, 9% p.a., 18 months, drawn 31 Jan 2026.
 *
 *   Total interest       = 500,000 x 0.09 x 18/12 = 67,500.00
 *   Interest per period  = 67,500 / 18            =  3,750.00
 *   Principal per period = floor2(500,000 / 18)   = 27,777.77
 *   Final period         = 500,000 - 17 x 27,777.77 = 27,777.91
 *
 *   Due dates are the last day of each month (31 Jan clamps to 28 Feb and
 *   then returns to the 31st -- see addMonthsUtc), 28 Feb 2026 through
 *   31 Jul 2027.
 */

const dbAvailable = await isLiveDatabaseAvailable();

function utc(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

function buildService(tx: Prisma.TransactionClient) {
  const accounts = new PrismaAccountRepository(tx);
  return new LoanServiceImpl(
    new PrismaLoanRepository(tx),
    new PrismaLoanScheduleRepository(tx),
    new AccountResolverImpl(accounts),
    new PrismaMoneyAccountRepository(tx),
    new JournalPostingServiceImpl(new PrismaJournalUnitOfWork(txAsClient(tx))),
    new PrismaLoanUnitOfWork(txAsClient(tx)),
  );
}

/** Balance of one Chart of Accounts row, as a debit-positive figure --
 * read as a DELTA around each step, never as an absolute, so the suite
 * says nothing about what else the database happens to contain. */
async function accountBalance(tx: Prisma.TransactionClient, accountId: string) {
  const totals = await tx.journalLine.aggregate({
    where: { accountId },
    _sum: { debit: true, credit: true },
  });
  return (totals._sum.debit ?? new Prisma.Decimal(0)).minus(
    totals._sum.credit ?? new Prisma.Decimal(0),
  );
}

describe.skipIf(!dbAvailable)('Scenario S-13 — loan lifecycle (live database)', () => {
  it('drawdown, three monthly accruals, a repayment, and the split at five reporting dates', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const service = buildService(tx);

      const bankGl = await getSeededAccount(tx, '1100');
      const notesPayable = await getSeededAccount(tx, '2500');
      const interestPayable = await getSeededAccount(tx, '2700');
      const interestExpense = await getSeededAccount(tx, '6250');

      const before = {
        bank: await accountBalance(tx, bankGl.id),
        notesPayable: await accountBalance(tx, notesPayable.id),
        interestPayable: await accountBalance(tx, interestPayable.id),
        interestExpense: await accountBalance(tx, interestExpense.id),
      };

      // ── 1. Drawdown: Dr Bank 500,000.00 / Cr Notes Payable 500,000.00 ──
      const { loan, schedule } = await service.createLoan({
        lenderName: 'Prime Bank',
        principal: '500000.00',
        interestRate: '0.09',
        startDate: utc('2026-01-31'),
        termMonths: 18,
        moneyAccountId: bank.id,
        createdByFounderId: maruf.id,
      });

      const drawdown = await tx.journalEntry.findUnique({
        where: { id: loan.drawdownJournalEntryId! },
        include: { lines: true },
      });
      expect(drawdown).not.toBeNull();
      expect(drawdown!.entryType).toBe('FOUNDER_LOAN');
      expect(drawdown!.isAdjusting).toBe(false);
      expect(drawdown!.sourceType).toBe('LOAN');
      expect(drawdown!.sourceId).toBe(loan.id);
      expect(drawdown!.lines).toHaveLength(2);

      const drawdownDebit = drawdown!.lines.find((l) => l.debit.greaterThan(0))!;
      expect(drawdownDebit.accountId).toBe(bankGl.id);
      expect(drawdownDebit.debit.toFixed(2)).toBe('500000.00');
      expect(drawdownDebit.moneyAccountId).toBe(bank.id);
      const drawdownCredit = drawdown!.lines.find((l) => l.credit.greaterThan(0))!;
      expect(drawdownCredit.accountId).toBe(notesPayable.id);
      expect(drawdownCredit.credit.toFixed(2)).toBe('500000.00');

      // The schedule committed in the same transaction, complete and exact.
      expect(schedule).toHaveLength(18);
      const principalTotal = schedule.reduce(
        (total, row) => total.plus(row.principalPortion),
        new Prisma.Decimal(0),
      );
      expect(principalTotal.toFixed(2)).toBe('500000.00');
      expect(schedule.at(-1)!.closingBalance.toFixed(2)).toBe('0.00');
      expect(schedule[0]!.principalPortion.toFixed(2)).toBe('27777.77');
      expect(schedule.at(-1)!.principalPortion.toFixed(2)).toBe('27777.91');
      expect(schedule[0]!.dueDate.toISOString().slice(0, 10)).toBe('2026-02-28');
      expect(schedule[1]!.dueDate.toISOString().slice(0, 10)).toBe('2026-03-31');
      expect(schedule.at(-1)!.dueDate.toISOString().slice(0, 10)).toBe('2027-07-31');

      // ── 2. Three monthly accruals, 3,750.00 each ───────────────────────
      //    Dr Interest Expense / Cr Interest Payable, adjusting, dated the
      //    period's own due date.
      for (const expected of [
        { periodNumber: 1, dueDate: '2026-02-28' },
        { periodNumber: 2, dueDate: '2026-03-31' },
        { periodNumber: 3, dueDate: '2026-04-30' },
      ]) {
        const result = await service.accrueInterest(loan.id, utc('2026-04-30'));
        expect(result.accrued!.periodNumber).toBe(expected.periodNumber);

        const entry = await tx.journalEntry.findUnique({
          where: { id: result.accrued!.journalEntryId! },
          include: { lines: true },
        });
        expect(entry!.entryType).toBe('EXPENSE');
        expect(entry!.isAdjusting).toBe(true);
        expect(entry!.entryDate.toISOString().slice(0, 10)).toBe(expected.dueDate);
        expect(entry!.lines).toHaveLength(2);
        const debit = entry!.lines.find((l) => l.debit.greaterThan(0))!;
        expect(debit.accountId).toBe(interestExpense.id);
        expect(debit.debit.toFixed(2)).toBe('3750.00');
        const credit = entry!.lines.find((l) => l.credit.greaterThan(0))!;
        expect(credit.accountId).toBe(interestPayable.id);
        expect(credit.credit.toFixed(2)).toBe('3750.00');
        // An accrual moves no cash.
        expect(entry!.lines.some((l) => l.moneyAccountId !== null)).toBe(false);
      }

      // ── 3. Idempotency (TR-JOB-01): the same call again posts nothing ──
      const entriesBeforeRetry = await tx.journalEntry.count();
      const retry = await service.accrueInterest(loan.id, utc('2026-04-30'));
      expect(retry.accrued).toBeNull();
      expect(retry.remaining).toBe(0);
      expect(await tx.journalEntry.count()).toBe(entriesBeforeRetry);

      const accruedRows = await tx.loanSchedule.findMany({
        where: { loanId: loan.id, status: 'POSTED' },
      });
      expect(accruedRows).toHaveLength(3);
      expect(new Set(accruedRows.map((r) => r.journalEntryId)).size).toBe(3);

      // ── 4. Repayment: one payment, two debits ─────────────────────────
      //    Dr Notes Payable    27,777.77
      //    Dr Interest Payable  3,750.00
      //    Cr Bank             31,527.77
      const repayment = await service.recordRepayment({
        loanId: loan.id,
        principalAmount: '27777.77',
        interestAmount: '3750.00',
        moneyAccountId: bank.id,
        entryDate: utc('2026-02-28'),
        createdByFounderId: maruf.id,
      });

      const repaymentEntry = await tx.journalEntry.findUnique({
        where: { id: repayment.entryId },
        include: { lines: true },
      });
      expect(repaymentEntry!.entryType).toBe('FOUNDER_LOAN_REPAYMENT');
      expect(repaymentEntry!.sourceId).toBe(loan.id);
      expect(repaymentEntry!.lines).toHaveLength(3);
      expect(
        repaymentEntry!.lines.find((l) => l.accountId === notesPayable.id)!.debit.toFixed(2),
      ).toBe('27777.77');
      expect(
        repaymentEntry!.lines.find((l) => l.accountId === interestPayable.id)!.debit.toFixed(2),
      ).toBe('3750.00');
      const moneyLine = repaymentEntry!.lines.find((l) => l.accountId === bankGl.id)!;
      expect(moneyLine.credit.toFixed(2)).toBe('31527.77');
      expect(moneyLine.moneyAccountId).toBe(bank.id);

      // ── 5. What the ledger now says, as deltas ────────────────────────
      //    Bank             +500,000.00 - 31,527.77 = +468,472.23 (debit)
      //    Notes Payable    -500,000.00 + 27,777.77 = -472,222.23 (credit)
      //    Interest Payable  -11,250.00 +  3,750.00 =   -7,500.00 (credit)
      //    Interest Expense  +11,250.00                            (debit)
      expect((await accountBalance(tx, bankGl.id)).minus(before.bank).toFixed(2)).toBe('468472.23');
      expect(
        (await accountBalance(tx, notesPayable.id)).minus(before.notesPayable).toFixed(2),
      ).toBe('-472222.23');
      expect(
        (await accountBalance(tx, interestPayable.id)).minus(before.interestPayable).toFixed(2),
      ).toBe('-7500.00');
      expect(
        (await accountBalance(tx, interestExpense.id)).minus(before.interestExpense).toFixed(2),
      ).toBe('11250.00');

      // ── 6. The split, at five reporting dates (F-42, AC-154) ──────────
      async function splitAt(dateOnly: string) {
        const split = await service.getCurrentLongTermSplit(loan.id, utc(dateOnly));
        return {
          current: split.currentPortion.toFixed(2),
          longTerm: split.longTermPortion.toFixed(2),
          total: split.currentPortion.plus(split.longTermPortion).toFixed(2),
        };
      }

      // At drawdown: twelve repayments fall inside the year, six do not.
      expect(await splitAt('2026-01-31')).toEqual({
        current: '333333.24',
        longTerm: '166666.76',
        total: '500000.00',
      });

      // Mid-life, both portions non-zero: periods 6..17 current, 18 long.
      expect(await splitAt('2026-06-30')).toEqual({
        current: '333333.24',
        longTerm: '27777.91',
        total: '361111.15',
      });

      // The boundary: the horizon (31 Jul 2027) is the final repayment's
      // own due date, so it counts as current and long-term empties.
      expect(await splitAt('2026-07-31')).toEqual({
        current: '333333.38',
        longTerm: '0.00',
        total: '333333.38',
      });

      // Inside the final twelve months, long-term is EXACTLY 0.00 -- the
      // reading the Balance Sheet gets wrong without this module.
      expect(await splitAt('2026-12-31')).toEqual({
        current: '194444.53',
        longTerm: '0.00',
        total: '194444.53',
      });

      // After the last repayment, nothing is left to present at all.
      expect(await splitAt('2027-07-31')).toEqual({
        current: '0.00',
        longTerm: '0.00',
        total: '0.00',
      });

      // The split is read from the SCHEDULE, so it does not move because a
      // repayment was or was not posted -- what it answers is what the
      // contract requires in the next twelve months. Its total at any date
      // is the closing balance of the last period already due.
      const persisted = await tx.loanSchedule.findMany({
        where: { loanId: loan.id },
        orderBy: { periodNumber: 'asc' },
      });
      expect(persisted[4]!.closingBalance.toFixed(2)).toBe('361111.15');
      expect(persisted[10]!.closingBalance.toFixed(2)).toBe('194444.53');
    });
  });

  it('rolls the drawdown entry back when the schedule write fails in the same transaction', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);

      // A unit of work whose Loan write always throws -- simulating a
      // failure on the SECOND write inside a transaction whose FIRST write
      // (the journal entry) already succeeded.
      class FailingLoanUnitOfWork implements LoanUnitOfWork {
        async runSerializable<T>(fn: (ctx: LoanWriteContext) => Promise<T>): Promise<T> {
          return txAsClient(tx).$transaction(
            async (inner) => {
              const failing: LoanRepository = {
                create: async () => {
                  throw new Error('simulated loan write failure');
                },
                findMany: async () => [],
                findById: async () => null,
                archive: async () => undefined,
              };
              return fn({
                journalRepository: new PrismaJournalRepository(inner),
                journalLineRepository: new PrismaJournalLineRepository(inner),
                loanRepository: failing,
                loanScheduleRepository: new PrismaLoanScheduleRepository(inner),
              });
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
          );
        }
      }

      const accounts = new PrismaAccountRepository(tx);
      const service = new LoanServiceImpl(
        new PrismaLoanRepository(tx),
        new PrismaLoanScheduleRepository(tx),
        new AccountResolverImpl(accounts),
        new PrismaMoneyAccountRepository(tx),
        new JournalPostingServiceImpl(new PrismaJournalUnitOfWork(txAsClient(tx))),
        new FailingLoanUnitOfWork(),
      );

      // NOTE on what this test can and cannot observe: the same structural
      // limit every other atomicity suite here records -- txAsClient means
      // a thrown error inside FailingLoanUnitOfWork's callback does NOT
      // make Postgres roll back the journal entry inserted moments earlier
      // in this same outer transaction; withRollback's own final rollback
      // undoes it uniformly instead. What genuine atomicity rests on:
      // PrismaLoanUnitOfWork opens exactly ONE `this.db.$transaction(...)`
      // and all three writes run inside that single callback. What THIS
      // test proves: createLoan propagates a failure from inside that
      // transaction as a rejection, and never leaves a Loan row or a
      // half-written schedule behind when it does -- a loan whose money
      // arrived but whose schedule was never written would understate
      // current liabilities at every reporting date afterwards, and the
      // ledger would still balance perfectly, so nothing would flag it.
      await expect(
        service.createLoan({
          lenderName: 'Prime Bank',
          principal: '500000.00',
          interestRate: '0.09',
          startDate: utc('2026-01-31'),
          termMonths: 18,
          moneyAccountId: bank.id,
          createdByFounderId: maruf.id,
        }),
        // An AppError, not the raw 'simulated loan write failure':
        // createLoan maps everything escaping its unit of work through
        // rethrowKnownOrMapDatabaseError, so a Two-Check Rule (BR-19) or
        // fiscal period lock (PL-01) rejection surfaces as its own typed
        // 422 rather than a generic 500. A simulated repository failure is
        // not a trigger, so it lands on that mapper's catch-all -- which is
        // the correct treatment for an unrecognized database error.
      ).rejects.toThrow(AppError);

      expect(await tx.loan.count()).toBe(0);
      expect(await tx.loanSchedule.count()).toBe(0);
    });
  });
});

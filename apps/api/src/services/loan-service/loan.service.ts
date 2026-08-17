import { Prisma, type Loan } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { ConflictError, NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { loanRepository } from '../../repositories/loan-repository/loan.repository.js';
import type { LoanRepository } from '../../repositories/loan-repository/types.js';
import { loanScheduleRepository } from '../../repositories/loan-schedule-repository/loan-schedule.repository.js';
import type { LoanScheduleRepository } from '../../repositories/loan-schedule-repository/types.js';
import { loanUnitOfWork } from '../../repositories/loan-unit-of-work/loan-unit-of-work.js';
import type { LoanUnitOfWork } from '../../repositories/loan-unit-of-work/types.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import {
  journalPostingService,
  rethrowKnownOrMapDatabaseError,
} from '../journal-posting/journal-posting.service.js';
import type {
  JournalEntryWithLines,
  JournalLineInput,
  JournalPostingService,
} from '../journal-posting/types.js';
import { accountResolver } from '../account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../account-resolver/types.js';
import { resolveMoneyLocation } from '../shared/resolve-money-location.js';
import {
  generateSchedule,
  splitCurrentLongTerm,
  startOfUtcDay,
  type CurrentLongTermSplit,
} from './schedule.js';
import type {
  AccrueInterestResult,
  CreateLoanInput,
  LoanListFilter,
  LoanService,
  LoanWithSchedule,
  RecordRepaymentInput,
} from './types.js';

/**
 * Provenance (FR-46): every entry this register posts -- drawdown,
 * accrual, repayment -- names the loan it came from, so a loan's complete
 * ledger history is one query and TR-TXN-04 can relate the entries of a
 * single action.
 */
const LOAN_SOURCE_TYPE = 'LOAN';

export class LoanServiceImpl implements LoanService {
  constructor(
    private readonly loans: LoanRepository = loanRepository,
    private readonly schedules: LoanScheduleRepository = loanScheduleRepository,
    private readonly resolver: AccountResolver = accountResolver,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly loanUow: LoanUnitOfWork = loanUnitOfWork,
    private readonly events: EventPublisher = eventBus,
  ) {}

  async createLoan(input: CreateLoanInput): Promise<LoanWithSchedule> {
    if (!input.lenderName.trim()) {
      throw new ValidationError('A loan needs a lender name');
    }
    const principal = new Prisma.Decimal(input.principal);
    const interestRate = new Prisma.Decimal(input.interestRate);
    if (!principal.greaterThan(0)) {
      throw new ValidationError('A loan principal must be greater than zero');
    }
    if (interestRate.isNegative()) {
      throw new ValidationError('A loan interest rate cannot be negative');
    }
    if (!Number.isInteger(input.termMonths) || input.termMonths < 1) {
      throw new ValidationError('A loan term must be a whole number of months, at least 1');
    }

    const startDate = startOfUtcDay(input.startDate);

    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.resolver,
      input.moneyAccountId,
    );

    // All three roles at once, so a chart missing more than one is fixed in
    // a single edit rather than discovered one exception at a time. They
    // are resolved HERE, at drawdown, and stored on the Loan row: every
    // later accrual and repayment reads the stored ids, so re-binding a
    // role tomorrow cannot retroactively move where this loan's remaining
    // entries land (R-11 is about never knowing a CODE, not about
    // re-resolving on every posting).
    const accounts = await this.resolver.resolveMany([
      'NOTES_PAYABLE',
      'INTEREST_EXPENSE',
      'INTEREST_PAYABLE',
    ]);
    const notesPayable = accounts.get('NOTES_PAYABLE')!;
    const interestExpense = accounts.get('INTEREST_EXPENSE')!;
    const interestPayable = accounts.get('INTEREST_PAYABLE')!;

    // Generated BEFORE the transaction opens: it is pure arithmetic over
    // the inputs (see schedule.ts), so it neither needs nor should hold a
    // SERIALIZABLE transaction open while it runs.
    const loanId = generateId();
    const plan = generateSchedule({
      principal,
      interestRate,
      startDate,
      termMonths: input.termMonths,
    });

    let drawdownEntry: JournalEntryWithLines | undefined;
    let result: LoanWithSchedule;
    try {
      result = await this.loanUow.runSerializable(async (ctx) => {
        // Rule 1 of Document 1 §3.1: I took out a loan.
        //   Dr Money location   Cr Notes Payable
        //
        // FOUNDER_LOAN is the JournalEntryType for "borrowed money came
        // in", and it is the closest the enum has: it predates this
        // register, when the only lender the business had was a founder,
        // and the schema is frozen for this phase so no LOAN_DRAWDOWN
        // value can be added yet. The ledger shape is identical either way
        // -- money location debited, NOTES_PAYABLE credited, exactly what
        // the Money Deposit register already posts for reason
        // FOUNDER_LOAN -- and the lender's actual name is on the entry's
        // reason and on the Loan row. When the enum does gain its own
        // value, these two lines and their repayment counterpart below are
        // the only places that change.
        const entry = await this.journalPosting.postWithinTransaction(ctx, {
          entryType: 'FOUNDER_LOAN',
          entryDate: startDate,
          createdByFounderId: input.createdByFounderId,
          reason: `Loan drawdown: ${input.lenderName}`,
          sourceType: LOAN_SOURCE_TYPE,
          sourceId: loanId,
          lines: [
            { accountId: moneyGLAccount.id, debit: principal, moneyAccountId: moneyAccount.id },
            { accountId: notesPayable.id, credit: principal },
          ],
        });
        drawdownEntry = entry;

        const loan = await ctx.loanRepository.create({
          id: loanId,
          lenderName: input.lenderName.trim(),
          principal,
          interestRate,
          startDate,
          termMonths: input.termMonths,
          notesPayableAccountId: notesPayable.id,
          interestExpenseAccountId: interestExpense.id,
          interestPayableAccountId: interestPayable.id,
          drawdownJournalEntryId: entry.id,
          createdByFounderId: input.createdByFounderId,
        });

        await ctx.loanScheduleRepository.createMany(
          plan.map((period) => ({
            id: generateId(),
            loanId: loan.id,
            periodNumber: period.periodNumber,
            dueDate: period.dueDate,
            principalPortion: period.principalPortion,
            interestPortion: period.interestPortion,
            closingBalance: period.closingBalance,
          })),
        );

        return { loan, schedule: await ctx.loanScheduleRepository.findByLoanId(loan.id) };
      });
    } catch (error) {
      // Same reasoning as every other composed write in this codebase: a
      // trigger rejection (Two-Check Rule BR-19, fiscal period lock PL-01)
      // must surface as its own 422, not a generic 500.
      throw rethrowKnownOrMapDatabaseError(error);
    }

    if (drawdownEntry) this.publishPosted(drawdownEntry);
    return result;
  }

  async listLoans(filter: LoanListFilter = {}): Promise<Loan[]> {
    return this.loans.findMany(filter);
  }

  async getLoan(id: string): Promise<LoanWithSchedule> {
    const loan = await this.requireLoan(id);
    return { loan, schedule: await this.schedules.findByLoanId(id) };
  }

  async archiveLoan(id: string): Promise<void> {
    await this.requireLoan(id);
    await this.loans.archive(id);
  }

  async accrueInterest(loanId: string, periodEnd: Date): Promise<AccrueInterestResult> {
    await this.requireLoan(loanId);
    const cutoff = startOfUtcDay(periodEnd);

    let accrualEntry: JournalEntryWithLines | undefined;
    let accrued: AccrueInterestResult['accrued'];
    try {
      accrued = await this.loanUow.runSerializable(async (ctx) => {
        // Read INSIDE the transaction, not before it. Under SERIALIZABLE
        // this is the first of the two locks behind TR-JOB-01: a second
        // caller reading the same row concurrently cannot also commit.
        const period = await ctx.loanScheduleRepository.findEarliestUnaccrued(loanId, cutoff);
        if (!period) return null;

        // An interest-free loan has nothing to post -- and an entry with a
        // zero debit and a zero credit is rejected by the posting gateway,
        // correctly. The period is closed as SKIPPED so the job moves past
        // it instead of retrying it forever.
        if (period.interestPortion.isZero()) {
          await ctx.loanScheduleRepository.markSkipped(period.id);
          return { ...period, status: 'SKIPPED' as const };
        }

        // Rule 2 of Document 1 §3.1: interest accrued this period.
        //   Dr Interest Expense   Cr Interest Payable
        // Dated the period's own due date, not today: an accrual belongs to
        // the period it accrued in, which is the entire point of AC-089.
        const loan = await ctx.loanRepository.findById(loanId);
        if (!loan) throw new NotFoundError(`Loan ${loanId} does not exist`);

        const entry = await this.journalPosting.postWithinTransaction(ctx, {
          entryType: 'EXPENSE',
          entryDate: period.dueDate,
          createdByFounderId: loan.createdByFounderId,
          reason: `Interest accrued (period ${period.periodNumber}): ${loan.lenderName}`,
          sourceType: LOAN_SOURCE_TYPE,
          sourceId: loan.id,
          // TR-ADJ-02: this is an adjusting entry. Trigger 10 reads the
          // flag -- it is what lets the accrual still land while its period
          // is being closed, when ordinary postings are already shut out.
          isAdjusting: true,
          lines: [
            { accountId: loan.interestExpenseAccountId, debit: period.interestPortion },
            { accountId: loan.interestPayableAccountId, credit: period.interestPortion },
          ],
        });
        accrualEntry = entry;

        const postedAt = new Date();
        const linked = await ctx.loanScheduleRepository.markAccrued(period.id, {
          journalEntryId: entry.id,
          postedAt,
        });
        if (!linked) {
          // The row was linked by someone else between the read above and
          // this write. Throwing rolls the entry we just posted back out
          // with it -- which is exactly why the post and the link share one
          // transaction.
          throw new ConflictError(
            `Interest for period ${period.periodNumber} of this loan was recorded a moment ago ` +
              'by another run. Nothing has been recorded twice — refresh to see it.',
            { rule: 'TR-JOB-01' },
          );
        }

        return {
          ...period,
          status: 'POSTED' as const,
          journalEntryId: entry.id,
          postedAt,
        };
      });
    } catch (error) {
      throw rethrowKnownOrMapDatabaseError(error);
    }

    if (accrualEntry) this.publishPosted(accrualEntry);
    return { accrued, remaining: await this.schedules.countUnaccrued(loanId, cutoff) };
  }

  async getCurrentLongTermSplit(loanId: string, asOfDate: Date): Promise<CurrentLongTermSplit> {
    await this.requireLoan(loanId);
    const schedule = await this.schedules.findByLoanId(loanId);
    return splitCurrentLongTerm(schedule, asOfDate);
  }

  async recordRepayment(
    input: RecordRepaymentInput,
  ): Promise<{ entryId: string; referenceNumber: string }> {
    const loan = await this.requireLoan(input.loanId);
    if (loan.archivedAt) {
      throw new ValidationError('Cannot record a repayment against an archived loan');
    }

    const principalAmount = new Prisma.Decimal(input.principalAmount);
    const interestAmount = new Prisma.Decimal(input.interestAmount);
    if (principalAmount.isNegative() || interestAmount.isNegative()) {
      throw new ValidationError('Repayment amounts cannot be negative');
    }
    if (principalAmount.plus(interestAmount).isZero()) {
      throw new ValidationError('A repayment must repay principal, interest, or both');
    }
    // Defense in depth, and deliberately the ORIGINAL principal rather than
    // the outstanding balance: how much of this loan is still owed is a
    // question the ledger cannot answer, because Notes Payable is one
    // account shared by every loan. The schedule knows what was PLANNED;
    // what was actually repaid is the ledger's business. What this catches
    // is the mistyped-amount case, which is the one that actually happens.
    if (principalAmount.greaterThan(loan.principal)) {
      throw new ValidationError(
        'Principal repaid cannot exceed the original loan principal ' +
          `(${loan.principal.toFixed(2)})`,
      );
    }

    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.resolver,
      input.moneyAccountId,
    );

    // Rules 3 and 4 of Document 1 §3.2, composed into the ONE entry the one
    // payment actually was:
    //   I repaid loan principal     Dr Notes Payable      Cr Money location
    //   I paid accrued interest     Dr Interest Payable   Cr Money location
    // Two debits, one credit for the total that left the bank. Note what is
    // absent: no expense line. The interest was already expensed when it
    // accrued; paying it settles a liability. And principal repayment moves
    // no equity at all (INV-17).
    const lines: JournalLineInput[] = [];
    if (principalAmount.greaterThan(0)) {
      lines.push({ accountId: loan.notesPayableAccountId, debit: principalAmount });
    }
    if (interestAmount.greaterThan(0)) {
      lines.push({ accountId: loan.interestPayableAccountId, debit: interestAmount });
    }
    lines.push({
      accountId: moneyGLAccount.id,
      credit: principalAmount.plus(interestAmount),
      moneyAccountId: moneyAccount.id,
    });

    // The ordinary posting path, not the Loan unit of work: a repayment
    // writes to the ledger and to nothing else, so there is no second write
    // to be atomic with -- and `post()` publishes its own journal.posted.
    const entry = await this.journalPosting.post({
      entryType: 'FOUNDER_LOAN_REPAYMENT',
      entryDate: input.entryDate ?? new Date(),
      createdByFounderId: input.createdByFounderId,
      reason: input.note || `Loan repayment: ${loan.lenderName}`,
      sourceType: LOAN_SOURCE_TYPE,
      sourceId: loan.id,
      lines,
    });

    return { entryId: entry.id, referenceNumber: entry.referenceNumber };
  }

  private async requireLoan(id: string): Promise<Loan> {
    const loan = await this.loans.findById(id);
    if (!loan) {
      throw new NotFoundError(`Loan ${id} does not exist`);
    }
    return loan;
  }

  /** Best-effort, post-commit only -- postWithinTransaction never publishes
   * anything on its own, so journal.posted is republished here so
   * Dashboard/Timeline/Audit Trail see these entries like any other normal
   * posting (same reasoning as the Asset Register's own publishers). */
  private publishPosted(entry: JournalEntryWithLines): void {
    try {
      this.events.publish(
        createEvent('journal.posted', {
          entryId: entry.id,
          referenceNumber: entry.referenceNumber,
          entryType: entry.entryType,
          createdByFounderId: entry.createdByFounderId,
        }),
      );
    } catch {
      // Deliberately swallowed -- same reasoning as every other post-commit
      // publisher in this codebase.
    }
  }
}

export const loanService = new LoanServiceImpl();

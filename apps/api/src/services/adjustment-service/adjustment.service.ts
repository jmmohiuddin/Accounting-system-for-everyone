import { Prisma } from '@prisma/client';
import type {
  Account,
  AdjustmentItemType,
  AdjustmentSchedule,
  AccountType,
  DeferredRevenueItem,
  PrepaidItem,
} from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { ConflictError, NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { prepaidItemRepository } from '../../repositories/prepaid-item-repository/prepaid-item.repository.js';
import type { PrepaidItemRepository } from '../../repositories/prepaid-item-repository/types.js';
import { deferredRevenueItemRepository } from '../../repositories/deferred-revenue-repository/deferred-revenue.repository.js';
import type { DeferredRevenueItemRepository } from '../../repositories/deferred-revenue-repository/types.js';
import { adjustmentScheduleRepository } from '../../repositories/adjustment-schedule-repository/adjustment-schedule.repository.js';
import type {
  AdjustmentScheduleRepository,
  CreateAdjustmentScheduleData,
} from '../../repositories/adjustment-schedule-repository/types.js';
import { journalRepository } from '../../repositories/journal-repository/journal.repository.js';
import type { JournalRepository } from '../../repositories/journal-repository/types.js';
import { adjustmentUnitOfWork } from '../../repositories/adjustment-unit-of-work/adjustment-unit-of-work.js';
import type { AdjustmentUnitOfWork } from '../../repositories/adjustment-unit-of-work/types.js';
import { journalPostingService } from '../journal-posting/journal-posting.service.js';
import type { JournalEntryWithLines, JournalPostingService } from '../journal-posting/types.js';
import { accountResolver } from '../account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../account-resolver/types.js';
import { resolveMoneyLocation } from '../shared/resolve-money-location.js';
import { planPeriods } from './schedule-planner.js';
import { deferredRevenueExplanation, prepaidReleaseExplanation } from './explanations.js';
import type {
  AdjustmentProposal,
  AdjustmentService,
  CollectAccruedRevenueInput,
  CreateDeferredRevenueItemInput,
  CreatePrepaidItemInput,
  DeferredRevenueItemWithSchedule,
  PostAdjustmentInput,
  PostAdjustmentResult,
  PrepaidItemWithSchedule,
  RecordAccruedExpenseInput,
  RecordAccruedRevenueInput,
  SettleAccruedExpenseInput,
} from './types.js';

/** FR-46: what every entry this engine posts says about its own origin.
 * The schedule-fired ones also carry the schedule row's id in `sourceId`,
 * which is what lets an auditor walk from a ledger entry back to the plan
 * that produced it and see that it fired exactly once. */
const SOURCE_SCHEDULE = 'adjustment-schedule';
const SOURCE_PREPAID_ITEM = 'prepaid-item';
const SOURCE_DEFERRED_ITEM = 'deferred-revenue-item';
const SOURCE_ACCRUED_EXPENSE = 'accrued-expense';
const SOURCE_ACCRUED_EXPENSE_SETTLEMENT = 'accrued-expense-settlement';
const SOURCE_ACCRUED_REVENUE = 'accrued-revenue';
const SOURCE_ACCRUED_REVENUE_COLLECTION = 'accrued-revenue-collection';

/**
 * The Adjustment Engine (M14, FR-130..FR-136, AC-186) — see types.ts for
 * the four timing differences it exists to correct and why only two of
 * them are schedulable.
 *
 * The posting rules below are Document 1 §3.1/§3.2 verbatim, and this is
 * the only place in the codebase that implements them:
 *
 *   paid ahead for something          debit Prepaid Expense   credit money location
 *   the prepaid period has elapsed    debit expense category  credit Prepaid Expense
 *   a customer paid before delivery   debit money location    credit Unearned Revenue
 *   delivered what was prepaid        debit Unearned Revenue  credit revenue category
 *   owed but not yet paid             debit expense category  credit Accrued Liability
 *   paid an accrued amount            debit Accrued Liability credit money location
 *   earned but not yet billed         debit Accrued Revenue   credit revenue category
 *
 * Every fixed account in that table is resolved by SEMANTIC ROLE (R-11) —
 * PREPAID_EXPENSE, UNEARNED_REVENUE, ACCRUED_LIABILITY, ACCRUED_REVENUE —
 * never by the four-digit code that happens to carry the role today. The
 * expense and revenue CATEGORIES are the other kind of account entirely:
 * caller-supplied, because which category a cost belongs to is a business
 * fact this engine has no basis to decide.
 */
export class AdjustmentServiceImpl implements AdjustmentService {
  constructor(
    private readonly prepaidItems: PrepaidItemRepository = prepaidItemRepository,
    private readonly deferredItems: DeferredRevenueItemRepository = deferredRevenueItemRepository,
    private readonly schedules: AdjustmentScheduleRepository = adjustmentScheduleRepository,
    private readonly accounts: AccountRepository = accountRepository,
    private readonly resolver: AccountResolver = accountResolver,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    /** Read-only use: `postAdjustment`'s idempotent path has to return the
     * entry a row already produced. Every WRITE to the ledger still goes
     * through JournalPostingService and nothing else (A1). */
    private readonly journalEntries: JournalRepository = journalRepository,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly adjustmentUow: AdjustmentUnitOfWork = adjustmentUnitOfWork,
    private readonly events: EventPublisher = eventBus,
  ) {}

  // ── Prepaid expenses (AC-090, F-43) ────────────────────────────────────

  async createPrepaidItem(input: CreatePrepaidItemInput): Promise<PrepaidItemWithSchedule> {
    const totalAmount = this.requirePositiveAmount(input.totalAmount, 'A prepaid amount');
    const description = this.requireDescription(input.description, 'A prepaid item');

    const expenseAccount = await this.requireAccountOfType(
      input.expenseAccountId,
      'EXPENSE',
      'expense category',
    );
    // The asset side is the PREPAID_EXPENSE role, never a code (R-11).
    const prepaidAccount = await this.resolver.resolve('PREPAID_EXPENSE');
    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.resolver,
      input.moneyAccountId,
    );

    // Planned BEFORE the transaction opens, deliberately: planPeriods is
    // pure and rejects an unschedulable coverage window (see its own doc
    // comment), and finding that out with nothing yet written is strictly
    // better than finding it out mid-write and rolling back a journal post.
    const planned = planPeriods({
      totalAmount,
      coverageStart: input.coverageStart,
      coverageEnd: input.coverageEnd,
      periodCount: input.periodCount,
    });

    const itemId = generateId();
    const entryDate = input.entryDate ?? input.coverageStart;

    const result = await this.adjustmentUow.runSerializable(async (ctx) => {
      // "I paid ahead for something": debit Prepaid Expense (asset),
      // credit the money location. Not an adjusting entry — nothing is
      // being corrected yet; a real payment happened on a real date. The
      // adjusting entries are the RELEASES, which come later.
      const sourceEntry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: 'ASSET_CONVERSION',
        entryDate,
        createdByFounderId: input.createdByFounderId,
        reason: `Paid in advance: ${description}`,
        sourceType: SOURCE_PREPAID_ITEM,
        sourceId: itemId,
        lines: [
          { accountId: prepaidAccount.id, debit: totalAmount },
          { accountId: moneyGLAccount.id, credit: totalAmount, moneyAccountId: moneyAccount.id },
        ],
      });

      const item = await ctx.prepaidItemRepository.create({
        id: itemId,
        description,
        totalAmount,
        coverageStart: input.coverageStart,
        coverageEnd: input.coverageEnd,
        periodCount: input.periodCount,
        prepaidAccountId: prepaidAccount.id,
        expenseAccountId: expenseAccount.id,
        sourceJournalEntryId: sourceEntry.id,
        createdByFounderId: input.createdByFounderId,
      });

      const schedule = await ctx.adjustmentScheduleRepository.createMany(
        toScheduleRows('PREPAID_EXPENSE', itemId, planned),
      );

      return { item, schedule, sourceEntry };
    });

    this.republishPosted(result.sourceEntry);
    return result;
  }

  async generatePrepaidSchedule(item: PrepaidItem): Promise<AdjustmentSchedule[]> {
    return this.generateSchedule('PREPAID_EXPENSE', item);
  }

  // ── Deferred revenue (AC-091, AC-092, F-44) ────────────────────────────

  async createDeferredRevenueItem(
    input: CreateDeferredRevenueItemInput,
  ): Promise<DeferredRevenueItemWithSchedule> {
    const totalAmount = this.requirePositiveAmount(input.totalAmount, 'A deferred revenue amount');
    const description = this.requireDescription(input.description, 'A deferred revenue item');

    const revenueAccount = await this.requireAccountOfType(
      input.revenueAccountId,
      'REVENUE',
      'revenue category',
    );
    const deferredAccount = await this.resolver.resolve('UNEARNED_REVENUE');
    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.resolver,
      input.moneyAccountId,
    );

    const planned = planPeriods({
      totalAmount,
      coverageStart: input.coverageStart,
      coverageEnd: input.coverageEnd,
      periodCount: input.periodCount,
    });

    const itemId = generateId();
    const entryDate = input.entryDate ?? input.coverageStart;

    const result = await this.adjustmentUow.runSerializable(async (ctx) => {
      // "A customer paid me before I delivered": debit the money location,
      // credit Unearned Revenue. Note what is NOT here — no revenue
      // account is touched, because none has been earned yet; that is the
      // entire point of the entry.
      //
      // entryType REVENUE classifies the ACTION ("a customer paid us"),
      // which is the same thing Money Deposit Service already does for a
      // client payment. It says nothing about which accounts moved — the
      // lines do — and no report reads revenue off entryType, so a
      // liability-side receipt classified this way cannot inflate income.
      const sourceEntry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: 'REVENUE',
        entryDate,
        createdByFounderId: input.createdByFounderId,
        reason: `Received in advance: ${description}`,
        sourceType: SOURCE_DEFERRED_ITEM,
        sourceId: itemId,
        lines: [
          { accountId: moneyGLAccount.id, debit: totalAmount, moneyAccountId: moneyAccount.id },
          { accountId: deferredAccount.id, credit: totalAmount },
        ],
      });

      const item = await ctx.deferredRevenueItemRepository.create({
        id: itemId,
        description,
        totalAmount,
        coverageStart: input.coverageStart,
        coverageEnd: input.coverageEnd,
        periodCount: input.periodCount,
        deferredAccountId: deferredAccount.id,
        revenueAccountId: revenueAccount.id,
        clientId: input.clientId,
        sourceJournalEntryId: sourceEntry.id,
        createdByFounderId: input.createdByFounderId,
      });

      const schedule = await ctx.adjustmentScheduleRepository.createMany(
        toScheduleRows('DEFERRED_REVENUE', itemId, planned),
      );

      return { item, schedule, sourceEntry };
    });

    this.republishPosted(result.sourceEntry);
    return result;
  }

  async generateDeferredSchedule(item: DeferredRevenueItem): Promise<AdjustmentSchedule[]> {
    return this.generateSchedule('DEFERRED_REVENUE', item);
  }

  /** Both generators are the same function over a different itemType —
   * F-43 and F-44 are literally the same arithmetic (see rounding.ts), and
   * an item's coverage window plus its period count is all either needs.
   *
   * Idempotent for the same reason posting is: a schedule already written
   * is returned untouched rather than duplicated. Rewriting it would be
   * worse than a no-op — the rounding residual sits in the last period, so
   * a second plan alongside the first would release the item twice AND
   * disagree with the ledger about how much is left. */
  private async generateSchedule(
    itemType: Extract<AdjustmentItemType, 'PREPAID_EXPENSE' | 'DEFERRED_REVENUE'>,
    item: PrepaidItem | DeferredRevenueItem,
  ): Promise<AdjustmentSchedule[]> {
    const existing = await this.schedules.findByItem(itemType, item.id);
    if (existing.length > 0) return existing;

    const planned = planPeriods({
      totalAmount: item.totalAmount,
      coverageStart: item.coverageStart,
      coverageEnd: item.coverageEnd,
      periodCount: item.periodCount,
    });
    return this.schedules.createMany(toScheduleRows(itemType, item.id, planned));
  }

  // ── Firing one scheduled row (TR-JOB-01) ───────────────────────────────

  async postAdjustment(input: PostAdjustmentInput): Promise<PostAdjustmentResult> {
    const row = await this.schedules.findById(input.scheduleId);
    if (!row) {
      throw new NotFoundError(`Adjustment schedule ${input.scheduleId} does not exist`);
    }
    if (row.itemType === 'LOAN_INTEREST') {
      throw new ValidationError(
        'Loan interest is recorded from the loan itself, not from here. Open the loan and ' +
          'record the interest there.',
      );
    }
    if (row.status === 'SKIPPED') {
      throw new ValidationError(
        'This step was cancelled before it ran, so it can no longer be recorded. Nothing has ' +
          'changed.',
      );
    }

    // Idempotency fast path (TR-JOB-01). A row that already produced an
    // entry answers with THAT entry — a scheduled job re-running is normal,
    // and the honest answer to "post this" when it is already posted is the
    // posting that exists, not an error and certainly not a second entry.
    // This check is a courtesy, not the guarantee: the authority is the
    // guarded UPDATE inside the transaction below, which is what holds when
    // two runs race.
    if (row.journalEntryId) {
      return {
        schedule: row,
        journalEntry: await this.requireEntry(row.journalEntryId),
        alreadyPosted: true,
      };
    }

    const { debitAccountId, creditAccountId, reason } = await this.resolveScheduledPosting(row);
    const entryDate = input.entryDate ?? row.periodEnd;

    const result = await this.adjustmentUow.runSerializable(async (ctx) => {
      // Re-read INSIDE the transaction. Under SERIALIZABLE this read is
      // part of the same snapshot as the guarded update below, so a
      // concurrent run either loses the write conflict or is seen here.
      const current = await ctx.adjustmentScheduleRepository.findById(row.id);
      if (!current) {
        throw new NotFoundError(`Adjustment schedule ${row.id} does not exist`);
      }
      if (current.journalEntryId) {
        const existing = await ctx.journalRepository.findById(current.journalEntryId);
        if (!existing) {
          throw new ConflictError(
            'This step says it has already run, but what it recorded ' +
              `(${current.journalEntryId}) is missing. Nothing has changed. Please report ` +
              'this — a saved record should never disappear.',
          );
        }
        return { schedule: current, journalEntry: existing, alreadyPosted: true };
      }

      const journalEntry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: row.itemType === 'PREPAID_EXPENSE' ? 'EXPENSE' : 'REVENUE',
        entryDate,
        createdByFounderId: input.createdByFounderId,
        reason,
        // AC-186: THIS is the adjusting entry. The entry that created the
        // prepaid asset or the unearned-revenue liability was not one.
        isAdjusting: true,
        sourceType: SOURCE_SCHEDULE,
        sourceId: row.id,
        lines: [
          { accountId: debitAccountId, debit: row.amount },
          { accountId: creditAccountId, credit: row.amount },
        ],
      });

      // The real idempotency guarantee: this UPDATE matches only a row
      // that has never posted (see the repository's own note). A null
      // return means another writer got there first, so this whole
      // transaction — the entry included — is rolled back rather than
      // leaving a second entry behind with nothing pointing at it.
      const posted = await ctx.adjustmentScheduleRepository.markPosted(row.id, {
        journalEntryId: journalEntry.id,
        postedAt: new Date(),
      });
      if (!posted) {
        throw new ConflictError(
          'This step was recorded a moment ago by another run. Nothing has been recorded ' +
            'twice — refresh to see it.',
        );
      }

      return { schedule: posted, journalEntry, alreadyPosted: false };
    });

    if (!result.alreadyPosted) {
      this.republishPosted(result.journalEntry);
    }
    return result;
  }

  async skipAdjustment(scheduleId: string): Promise<AdjustmentSchedule> {
    const row = await this.schedules.findById(scheduleId);
    if (!row) {
      throw new NotFoundError(`Adjustment schedule ${scheduleId} does not exist`);
    }
    const skipped = await this.schedules.markSkipped(scheduleId);
    if (!skipped) {
      if (row.status === 'SKIPPED') {
        throw new ValidationError('This step was already cancelled. Nothing has changed.');
      }
      // BR-02 (records are immutable) is why cancelling is impossible here;
      // the rule id belongs in the log, not in the sentence.
      throw new ValidationError(
        'This step has already been recorded, so it can no longer be cancelled. Nothing in ' +
          'your books is ever edited or deleted — record a correction instead.',
        { rule: 'BR-02' },
      );
    }
    return skipped;
  }

  /** Which two accounts one scheduled row moves, and why. Both directions
   * come straight from Document 1 §3.1's table; the accounts come from the
   * ITEM (where they were stored at creation), never re-resolved by role
   * here — see PrepaidItem.prepaidAccountId's schema note for why a
   * mid-schedule chart change must not move the remaining releases. */
  private async resolveScheduledPosting(row: AdjustmentSchedule): Promise<{
    debitAccountId: string;
    creditAccountId: string;
    reason: string;
  }> {
    if (row.itemType === 'PREPAID_EXPENSE') {
      const item = await this.prepaidItems.findById(row.itemId);
      if (!item) {
        throw new NotFoundError(`Prepaid item ${row.itemId} does not exist`);
      }
      // "The prepaid period has elapsed": debit the expense category,
      // credit Prepaid Expense.
      return {
        debitAccountId: item.expenseAccountId,
        creditAccountId: item.prepaidAccountId,
        reason: `Prepaid release ${row.periodNumber}/${item.periodCount}: ${item.description}`,
      };
    }

    const item = await this.deferredItems.findById(row.itemId);
    if (!item) {
      throw new NotFoundError(`Deferred revenue item ${row.itemId} does not exist`);
    }
    // "I delivered what was prepaid": debit Unearned Revenue, credit the
    // revenue category.
    return {
      debitAccountId: item.deferredAccountId,
      creditAccountId: item.revenueAccountId,
      reason: `Deferred revenue recognized ${row.periodNumber}/${item.periodCount}: ${item.description}`,
    };
  }

  // ── Proposals (TR-ADJ-01, FR-141, FR-135) ──────────────────────────────

  async proposeAdjustments(periodStart: Date, periodEnd: Date): Promise<AdjustmentProposal[]> {
    if (periodEnd.getTime() < periodStart.getTime()) {
      throw new ValidationError('A period cannot end before it starts');
    }

    // DUE means the period the row covers has ELAPSED within this window —
    // so the filter is on periodEnd, never periodStart. A row whose period
    // merely STARTED in this window is not yet due; nothing has been used
    // up or delivered.
    //
    // LOAN_INTEREST rows are deliberately absent: the loan register owns
    // its own schedule and its own proposals, and two modules proposing the
    // same entry is how the same accrual gets posted twice.
    const due = [
      ...(await this.schedules.findMany({
        itemType: 'PREPAID_EXPENSE',
        status: 'SCHEDULED',
        dueOnOrAfter: periodStart,
        dueOnOrBefore: periodEnd,
      })),
      ...(await this.schedules.findMany({
        itemType: 'DEFERRED_REVENUE',
        status: 'SCHEDULED',
        dueOnOrAfter: periodStart,
        dueOnOrBefore: periodEnd,
      })),
    ];
    if (due.length === 0) return [];

    const prepaidRows = due.filter((row) => row.itemType === 'PREPAID_EXPENSE');
    const deferredRows = due.filter((row) => row.itemType === 'DEFERRED_REVENUE');

    // Batched, not one lookup per row: a period-end proposal list is read
    // whole, and a per-row round trip would make its cost grow with the
    // number of open schedules for no benefit.
    const [prepaidItems, deferredItems] = await Promise.all([
      this.prepaidItems.findManyByIds([...new Set(prepaidRows.map((row) => row.itemId))]),
      this.deferredItems.findManyByIds([...new Set(deferredRows.map((row) => row.itemId))]),
    ]);
    const prepaidById = new Map(prepaidItems.map((item) => [item.id, item]));
    const deferredById = new Map(deferredItems.map((item) => [item.id, item]));

    const accountsById = await this.loadAccounts([
      ...prepaidItems.flatMap((item) => [item.prepaidAccountId, item.expenseAccountId]),
      ...deferredItems.flatMap((item) => [item.deferredAccountId, item.revenueAccountId]),
    ]);

    const proposals: AdjustmentProposal[] = [];
    for (const row of due) {
      if (row.itemType === 'PREPAID_EXPENSE') {
        const item = prepaidById.get(row.itemId);
        if (!item) continue;
        const prepaid = accountsById.get(item.prepaidAccountId);
        const expense = accountsById.get(item.expenseAccountId);
        if (!prepaid || !expense) continue;

        proposals.push({
          scheduleId: row.id,
          itemType: row.itemType,
          itemId: item.id,
          description: item.description,
          periodNumber: row.periodNumber,
          periodStart: row.periodStart,
          periodEnd: row.periodEnd,
          amount: row.amount,
          debit: toProposedLine(expense, row.amount),
          credit: toProposedLine(prepaid, row.amount),
          explanation: prepaidReleaseExplanation({
            amount: row.amount,
            periodStart: row.periodStart,
            periodEnd: row.periodEnd,
            prepaidAccountName: prepaid.name,
            expenseAccountName: expense.name,
          }),
        });
        continue;
      }

      const item = deferredById.get(row.itemId);
      if (!item) continue;
      const deferred = accountsById.get(item.deferredAccountId);
      const revenue = accountsById.get(item.revenueAccountId);
      if (!deferred || !revenue) continue;

      proposals.push({
        scheduleId: row.id,
        itemType: row.itemType,
        itemId: item.id,
        description: item.description,
        periodNumber: row.periodNumber,
        periodStart: row.periodStart,
        periodEnd: row.periodEnd,
        amount: row.amount,
        debit: toProposedLine(deferred, row.amount),
        credit: toProposedLine(revenue, row.amount),
        explanation: deferredRevenueExplanation({
          amount: row.amount,
          periodStart: row.periodStart,
          periodEnd: row.periodEnd,
          deferredAccountName: deferred.name,
          revenueAccountName: revenue.name,
        }),
      });
    }

    // Due date first, then the item, then the period — the order a
    // reviewer reads a period-end list in.
    return proposals.sort(
      (a, b) =>
        a.periodEnd.getTime() - b.periodEnd.getTime() ||
        a.itemId.localeCompare(b.itemId) ||
        a.periodNumber - b.periodNumber,
    );
  }

  // ── The unscheduled pair: accruals ─────────────────────────────────────

  async recordAccruedExpense(input: RecordAccruedExpenseInput): Promise<JournalEntryWithLines> {
    const amount = this.requirePositiveAmount(input.amount, 'An accrued expense amount');
    const description = this.requireDescription(input.description, 'An accrued expense');
    const expenseAccount = await this.requireAccountOfType(
      input.expenseAccountId,
      'EXPENSE',
      'expense category',
    );
    const accruedLiability = await this.resolver.resolve('ACCRUED_LIABILITY');

    // "I owe it but haven't paid" (period end): debit the expense
    // category, credit Accrued Liability. No money location is involved,
    // which is exactly what makes this an adjusting entry — the cost
    // belongs to this period even though the cash has not moved.
    return this.journalPosting.post({
      entryType: 'EXPENSE',
      entryDate: input.entryDate,
      createdByFounderId: input.createdByFounderId,
      reason: `Accrued expense: ${description}`,
      isAdjusting: true,
      sourceType: SOURCE_ACCRUED_EXPENSE,
      lines: [
        { accountId: expenseAccount.id, debit: amount },
        { accountId: accruedLiability.id, credit: amount },
      ],
    });
  }

  async settleAccruedExpense(input: SettleAccruedExpenseInput): Promise<JournalEntryWithLines> {
    const amount = this.requirePositiveAmount(input.amount, 'A settlement amount');
    const description = this.requireDescription(input.description, 'A settlement');
    const accruedLiability = await this.resolver.resolve('ACCRUED_LIABILITY');
    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.resolver,
      input.moneyAccountId,
    );

    // "I paid an accrued amount": debit Accrued Liability, credit the
    // money location. NOT adjusting — the expense was already recognized
    // when it was accrued, and recognizing it again here would double the
    // cost. This entry is what takes the liability back to zero.
    return this.journalPosting.post({
      entryType: 'EXPENSE',
      entryDate: input.entryDate,
      createdByFounderId: input.createdByFounderId,
      reason: `Paid accrued expense: ${description}`,
      sourceType: SOURCE_ACCRUED_EXPENSE_SETTLEMENT,
      lines: [
        { accountId: accruedLiability.id, debit: amount },
        { accountId: moneyGLAccount.id, credit: amount, moneyAccountId: moneyAccount.id },
      ],
    });
  }

  async recordAccruedRevenue(input: RecordAccruedRevenueInput): Promise<JournalEntryWithLines> {
    const amount = this.requirePositiveAmount(input.amount, 'An accrued revenue amount');
    const description = this.requireDescription(input.description, 'Accrued revenue');
    const revenueAccount = await this.requireAccountOfType(
      input.revenueAccountId,
      'REVENUE',
      'revenue category',
    );
    const accruedRevenue = await this.resolver.resolve('ACCRUED_REVENUE');

    // "I earned it but haven't billed yet" (period end): debit Accrued
    // Revenue (asset), credit the revenue category.
    return this.journalPosting.post({
      entryType: 'REVENUE',
      entryDate: input.entryDate,
      createdByFounderId: input.createdByFounderId,
      reason: `Accrued revenue: ${description}`,
      isAdjusting: true,
      sourceType: SOURCE_ACCRUED_REVENUE,
      lines: [
        { accountId: accruedRevenue.id, debit: amount },
        { accountId: revenueAccount.id, credit: amount },
      ],
    });
  }

  async collectAccruedRevenue(input: CollectAccruedRevenueInput): Promise<JournalEntryWithLines> {
    const amount = this.requirePositiveAmount(input.amount, 'A collection amount');
    const description = this.requireDescription(input.description, 'A collection');
    const accruedRevenue = await this.resolver.resolve('ACCRUED_REVENUE');
    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.resolver,
      input.moneyAccountId,
    );

    // The mirror of settleAccruedExpense, and equally not adjusting: the
    // revenue was recognized when it was accrued. Debit the money
    // location, credit Accrued Revenue — the asset clears to zero.
    return this.journalPosting.post({
      entryType: 'REVENUE',
      entryDate: input.entryDate,
      createdByFounderId: input.createdByFounderId,
      reason: `Collected accrued revenue: ${description}`,
      sourceType: SOURCE_ACCRUED_REVENUE_COLLECTION,
      lines: [
        { accountId: moneyGLAccount.id, debit: amount, moneyAccountId: moneyAccount.id },
        { accountId: accruedRevenue.id, credit: amount },
      ],
    });
  }

  // ── Reads ──────────────────────────────────────────────────────────────

  async listPrepaidItems(filter: { includeArchived?: boolean } = {}): Promise<PrepaidItem[]> {
    return this.prepaidItems.findMany(filter);
  }

  async listDeferredRevenueItems(
    filter: { includeArchived?: boolean; clientId?: string } = {},
  ): Promise<DeferredRevenueItem[]> {
    return this.deferredItems.findMany(filter);
  }

  async listSchedule(itemType: AdjustmentItemType, itemId: string): Promise<AdjustmentSchedule[]> {
    return this.schedules.findByItem(itemType, itemId);
  }

  // ── Shared guards and lookups ──────────────────────────────────────────

  private requirePositiveAmount(value: string, label: string): Prisma.Decimal {
    const amount = new Prisma.Decimal(value);
    if (!amount.greaterThan(0)) {
      throw new ValidationError(`${label} must be greater than zero`);
    }
    return amount;
  }

  private requireDescription(value: string, label: string): string {
    const description = value.trim();
    if (!description) {
      throw new ValidationError(`${label} needs a description`);
    }
    return description;
  }

  /** Caller-supplied category accounts are checked for TYPE, not for role:
   * a founder can have any number of expense or revenue categories and
   * this engine has no business preferring one, but posting a prepaid
   * release into (say) a liability account would silently produce a
   * balanced entry that means nothing. */
  private async requireAccountOfType(
    accountId: string,
    type: AccountType,
    label: string,
  ): Promise<Account> {
    const account = await this.accounts.findById(accountId);
    if (!account) {
      throw new NotFoundError(`Account ${accountId} does not exist`);
    }
    if (account.archivedAt) {
      throw new ValidationError(`Account ${account.code} ${account.name} is archived`);
    }
    if (account.type !== type) {
      throw new ValidationError(
        `Account ${account.code} ${account.name} is ${account.type}, but a ${label} must be ` +
          `${type}`,
      );
    }
    return account;
  }

  private async loadAccounts(ids: string[]): Promise<Map<string, Account>> {
    const unique = [...new Set(ids)];
    const found = await Promise.all(unique.map((id) => this.accounts.findById(id)));
    return new Map(found.flatMap((account) => (account ? [[account.id, account] as const] : [])));
  }

  /** Reads an entry this engine already knows exists, because a schedule
   * row points at it. A miss is a broken invariant, not a user error:
   * journal entries are immutable and never deleted (BR-02), so a dangling
   * `journalEntryId` means something outside this system removed one. */
  private async requireEntry(entryId: string): Promise<JournalEntryWithLines> {
    const entry = await this.journalEntries.findById(entryId);
    if (!entry) {
      throw new ConflictError(
        `A scheduled step points at a record (${entryId}) that is missing. Nothing has ` +
          'changed. Please report this — a saved record should never disappear.',
      );
    }
    return entry;
  }

  /** Best-effort, post-commit only — postWithinTransaction never publishes
   * anything on its own, so journal.posted is republished here so
   * Dashboard/Timeline/Audit Trail see these entries like any other
   * posting (same reasoning as Asset Register's own publisher). */
  private republishPosted(entry: JournalEntryWithLines): void {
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
      // Deliberately swallowed — same reasoning as every other post-commit
      // publisher in this codebase.
    }
  }
}

/** The plan, as repository rows. Kept out of the service methods because
 * both item types produce it identically and neither has any say in it. */
function toScheduleRows(
  itemType: Extract<AdjustmentItemType, 'PREPAID_EXPENSE' | 'DEFERRED_REVENUE'>,
  itemId: string,
  planned: ReturnType<typeof planPeriods>,
): CreateAdjustmentScheduleData[] {
  return planned.map((period) => ({
    id: generateId(),
    itemType,
    itemId,
    periodNumber: period.periodNumber,
    periodStart: period.periodStart,
    periodEnd: period.periodEnd,
    amount: period.amount,
  }));
}

function toProposedLine(account: Account, amount: Prisma.Decimal) {
  return {
    accountId: account.id,
    accountCode: account.code,
    accountName: account.name,
    amount,
  };
}

export const adjustmentService = new AdjustmentServiceImpl();

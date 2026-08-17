import { Prisma, type OfficeExpense } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { officeExpenseRepository } from '../../repositories/office-expense-repository/office-expense.repository.js';
import type { OfficeExpenseRepository } from '../../repositories/office-expense-repository/types.js';
import { officeExpenseUnitOfWork } from '../../repositories/office-expense-unit-of-work/office-expense-unit-of-work.js';
import type { OfficeExpenseUnitOfWork } from '../../repositories/office-expense-unit-of-work/types.js';
import {
  journalPostingService,
  rethrowKnownOrMapDatabaseError,
} from '../journal-posting/journal-posting.service.js';
import type { JournalPostingService } from '../journal-posting/types.js';
import { accountResolver } from '../account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../account-resolver/types.js';
import { resolveMoneyLocation } from '../shared/resolve-money-location.js';
import type {
  CreateOfficeExpenseInput,
  OfficeExpenseListFilter,
  OfficeExpenseService,
} from './types.js';

export class OfficeExpenseServiceImpl implements OfficeExpenseService {
  constructor(
    private readonly officeExpenses: OfficeExpenseRepository = officeExpenseRepository,
    private readonly resolver: AccountResolver = accountResolver,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly officeExpenseUow: OfficeExpenseUnitOfWork = officeExpenseUnitOfWork,
    private readonly events: EventPublisher = eventBus,
  ) {}

  async createOfficeExpense(input: CreateOfficeExpenseInput): Promise<OfficeExpense> {
    if (!input.category.trim()) {
      throw new ValidationError('An Office Expense needs a category');
    }
    if (!input.responsiblePerson.trim()) {
      throw new ValidationError('An Office Expense needs a responsible person');
    }
    const amount = new Prisma.Decimal(input.amount);
    if (!amount.greaterThan(0)) {
      throw new ValidationError('An Office Expense amount must be greater than zero');
    }

    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.resolver,
      input.moneyAccountId,
    );
    // Every Office Expense posts to the one OFFICE_EXPENSE account,
    // regardless of its free-text category — the same "one fixed account"
    // precedent Subscriptions already established with Tooling &
    // Subscriptions (founder decision 2026-08-09; see schema.prisma's
    // OfficeExpense comment and seed.ts). Asked for by role, never by code,
    // so renumbering or renaming that account leaves this untouched (R-11).
    const expenseAccount = await this.resolver.resolve('OFFICE_EXPENSE');
    const date = input.date ?? new Date();

    let postedReferenceNumber = '';
    let officeExpense: OfficeExpense;
    try {
      officeExpense = await this.officeExpenseUow.runSerializable(async (ctx) => {
        const entry = await this.journalPosting.postWithinTransaction(ctx, {
          entryType: 'EXPENSE',
          entryDate: date,
          createdByFounderId: input.createdByFounderId,
          reason: input.description || `Office expense: ${input.category}`,
          lines: [
            { accountId: expenseAccount.id, debit: amount },
            { accountId: moneyGLAccount.id, credit: amount, moneyAccountId: moneyAccount.id },
          ],
        });
        postedReferenceNumber = entry.referenceNumber;

        return ctx.officeExpenseRepository.create({
          id: generateId(),
          date,
          category: input.category,
          description: input.description,
          amount,
          moneyAccountId: moneyAccount.id,
          responsiblePerson: input.responsiblePerson,
          note: input.note,
          journalEntryId: entry.id,
          createdByFounderId: input.createdByFounderId,
        });
      });
    } catch (error) {
      // postWithinTransaction itself never maps database errors (only
      // JournalPostingService's own post()/reverse() do that) — a
      // Two-Check Rule (BR-19) rejection would otherwise reach the HTTP
      // layer as a generic 500 instead of 422, the exact gap found and
      // fixed in Subscriptions' markRenewed (DECISIONS.md 2026-07-31).
      throw rethrowKnownOrMapDatabaseError(error);
    }

    this.publishCreated(officeExpense, postedReferenceNumber);
    return officeExpense;
  }

  async listOfficeExpenses(filter: OfficeExpenseListFilter = {}): Promise<OfficeExpense[]> {
    return this.officeExpenses.findMany(filter);
  }

  async getOfficeExpense(id: string): Promise<OfficeExpense> {
    const officeExpense = await this.officeExpenses.findById(id);
    if (!officeExpense) {
      throw new NotFoundError(`Office Expense ${id} does not exist`);
    }
    return officeExpense;
  }

  async archiveOfficeExpense(id: string): Promise<void> {
    const existing = await this.officeExpenses.findById(id);
    if (!existing) {
      throw new NotFoundError(`Office Expense ${id} does not exist`);
    }
    await this.officeExpenses.archive(id);
  }

  /** Best-effort, post-commit only — postWithinTransaction never publishes
   * anything on its own, so journal.posted is republished here (same
   * reasoning as Asset/Subscription's own equivalent publishers). */
  private publishCreated(officeExpense: OfficeExpense, referenceNumber: string): void {
    try {
      this.events.publish(
        createEvent('journal.posted', {
          entryId: officeExpense.journalEntryId,
          referenceNumber,
          entryType: 'EXPENSE',
          createdByFounderId: officeExpense.createdByFounderId,
        }),
      );
      this.events.publish(
        createEvent('officeExpense.created', {
          officeExpenseId: officeExpense.id,
          journalEntryId: officeExpense.journalEntryId,
          amount: officeExpense.amount.toFixed(2),
          createdByFounderId: officeExpense.createdByFounderId,
        }),
      );
    } catch {
      // Deliberately swallowed — same reasoning as every other post-commit
      // publisher in this codebase.
    }
  }
}

export const officeExpenseService = new OfficeExpenseServiceImpl();

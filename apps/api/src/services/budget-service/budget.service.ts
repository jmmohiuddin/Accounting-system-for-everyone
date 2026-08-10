import type { Account, Budget } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { budgetRepository } from '../../repositories/budget-repository/budget.repository.js';
import type { BudgetRepository } from '../../repositories/budget-repository/types.js';
import { balanceEngine } from '../balance-engine/balance-engine.service.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import { resolveAccountByCode } from '../shared/resolve-account-by-code.js';
import { endOfMonth } from './month-math.js';
import type {
  BudgetListFilter,
  BudgetService,
  BudgetWithFigures,
  CreateBudgetInput,
  UpdateBudgetInput,
} from './types.js';

/** Fixed 90%/100% thresholds (founder decision 2026-08-10) -- a nudge,
 * never a configurable Policy, never a block on posting (EX-07). */
const WARNING_THRESHOLD = 90;
const EXCEEDED_THRESHOLD = 100;

export class BudgetServiceImpl implements BudgetService {
  constructor(
    private readonly budgets: BudgetRepository = budgetRepository,
    private readonly accounts: AccountRepository = accountRepository,
    private readonly balances: BalanceEngine = balanceEngine,
    private readonly events: EventPublisher = eventBus,
  ) {}

  async createBudget(input: CreateBudgetInput): Promise<BudgetWithFigures> {
    const amount = new Prisma.Decimal(input.amount);
    if (!amount.greaterThan(0)) {
      throw new ValidationError('A Budget amount must be greater than zero');
    }

    const account = await resolveAccountByCode(this.accounts, input.categoryAccountCode, 'EXPENSE');

    const existing = await this.budgets.findMany({
      month: input.month,
      categoryAccountId: account.id,
    });
    if (existing.length > 0) {
      throw new ValidationError(
        `A Budget already exists for ${account.name} in this month — archive it first`,
      );
    }

    const budget = await this.budgets.create({
      id: generateId(),
      categoryAccountId: account.id,
      month: input.month,
      amount,
      createdByFounderId: input.createdByFounderId,
    });

    this.events.publish(
      createEvent('budget.created', {
        budgetId: budget.id,
        categoryAccountId: budget.categoryAccountId,
        month: budget.month.toISOString(),
        createdByFounderId: input.createdByFounderId,
      }),
    );

    return this.attachFigures(budget, account);
  }

  async listBudgets(filter: BudgetListFilter = {}): Promise<BudgetWithFigures[]> {
    const budgets = await this.budgets.findMany(filter);
    return Promise.all(budgets.map((budget) => this.loadFigures(budget)));
  }

  async getBudget(id: string): Promise<BudgetWithFigures> {
    const budget = await this.budgets.findById(id);
    if (!budget) {
      throw new NotFoundError(`Budget ${id} does not exist`);
    }
    return this.loadFigures(budget);
  }

  async updateBudget(id: string, input: UpdateBudgetInput): Promise<BudgetWithFigures> {
    const existing = await this.budgets.findById(id);
    if (!existing) {
      throw new NotFoundError(`Budget ${id} does not exist`);
    }
    const amount = new Prisma.Decimal(input.amount);
    if (!amount.greaterThan(0)) {
      throw new ValidationError('A Budget amount must be greater than zero');
    }

    const updated = await this.budgets.update(id, { amount });
    this.events.publish(createEvent('budget.updated', { budgetId: updated.id }));
    return this.loadFigures(updated);
  }

  async archiveBudget(id: string): Promise<void> {
    const existing = await this.budgets.findById(id);
    if (!existing) {
      throw new NotFoundError(`Budget ${id} does not exist`);
    }
    await this.budgets.archive(id);
    this.events.publish(createEvent('budget.archived', { budgetId: id }));
  }

  private async loadFigures(budget: Budget): Promise<BudgetWithFigures> {
    const account = await this.accounts.getByIdOrThrow(budget.categoryAccountId);
    return this.attachFigures(budget, account);
  }

  private async attachFigures(
    budget: Budget,
    categoryAccount: Account,
  ): Promise<BudgetWithFigures> {
    const usedRaw = await this.balances.getAccountMovementForPeriod(
      budget.categoryAccountId,
      budget.month,
      endOfMonth(budget.month),
    );
    // EXPENSE accounts can, in principle, carry a negative period movement
    // (e.g. a correcting credit) -- clamp "used" at zero rather than show a
    // budget that's somehow gone negative; a Budget is a spending nudge,
    // not a full ledger view.
    const used = usedRaw.greaterThan(0) ? usedRaw : new Prisma.Decimal(0);
    const remaining = budget.amount.minus(used);
    const usedPercentage = budget.amount.isZero()
      ? 0
      : used.dividedBy(budget.amount).times(100).toDecimalPlaces(1).toNumber();

    const status =
      usedPercentage >= EXCEEDED_THRESHOLD
        ? 'EXCEEDED'
        : usedPercentage >= WARNING_THRESHOLD
          ? 'WARNING'
          : 'OK';

    return { budget, categoryAccount, used, remaining, usedPercentage, status };
  }
}

export const budgetService = new BudgetServiceImpl();

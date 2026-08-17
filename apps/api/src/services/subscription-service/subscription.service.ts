import { Prisma, type RecurringItem, type RecurringItemRenewal } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { policyRepository } from '../../repositories/policy-repository/policy.repository.js';
import type { PolicyRepository } from '../../repositories/policy-repository/types.js';
import { recurringItemRepository } from '../../repositories/recurring-item-repository/recurring-item.repository.js';
import type {
  RecurringItemRepository,
  RecurringItemWithRenewals,
} from '../../repositories/recurring-item-repository/types.js';
import { subscriptionUnitOfWork } from '../../repositories/subscription-unit-of-work/subscription-unit-of-work.js';
import type { SubscriptionUnitOfWork } from '../../repositories/subscription-unit-of-work/types.js';
import {
  journalPostingService,
  rethrowKnownOrMapDatabaseError,
} from '../journal-posting/journal-posting.service.js';
import type { JournalPostingService } from '../journal-posting/types.js';
import { accountResolver } from '../account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../account-resolver/types.js';
import { resolveAccountByCode } from '../shared/resolve-account-by-code.js';
import { resolveMoneyLocation } from '../shared/resolve-money-location.js';
import { addCycle } from './cycle-math.js';
import type {
  CreateSubscriptionInput,
  MarkRenewedInput,
  SubscriptionListFilter,
  SubscriptionService,
  UpdateSubscriptionInput,
} from './types.js';

const REMINDER_WINDOW_POLICY_KEY = 'subscription_reminder_window_days';
const DEFAULT_REMINDER_WINDOW_DAYS = 14;

export class SubscriptionServiceImpl implements SubscriptionService {
  constructor(
    private readonly subscriptions: RecurringItemRepository = recurringItemRepository,
    private readonly accounts: AccountRepository = accountRepository,
    private readonly resolver: AccountResolver = accountResolver,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly policies: PolicyRepository = policyRepository,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly subscriptionUow: SubscriptionUnitOfWork = subscriptionUnitOfWork,
    private readonly events: EventPublisher = eventBus,
  ) {}

  async createSubscription(input: CreateSubscriptionInput): Promise<RecurringItem> {
    if (!input.name.trim()) {
      throw new ValidationError('A subscription needs a name');
    }
    const amount = new Prisma.Decimal(input.amount);
    if (!amount.greaterThan(0)) {
      throw new ValidationError('A subscription amount must be greater than zero');
    }

    const categoryAccount = await resolveAccountByCode(
      this.accounts,
      input.categoryAccountCode,
      'EXPENSE',
    );
    // Confirms the Money Location exists — the resolved GL account isn't
    // needed at registration time (only at renewal, when a line is
    // actually posted), but a founder-supplied moneyAccountId is still an
    // ordinary, expected failure mode to resolve here.
    await resolveMoneyLocation(this.moneyAccounts, this.resolver, input.moneyAccountId);

    const subscription = await this.subscriptions.create({
      id: generateId(),
      name: input.name,
      vendorId: input.vendorId,
      categoryAccountId: categoryAccount.id,
      amount,
      cycle: input.cycle,
      nextRenewalDate: input.nextRenewalDate,
      moneyAccountId: input.moneyAccountId,
      owningFounderId: input.owningFounderId,
      createdByFounderId: input.createdByFounderId,
    });

    this.events.publish(
      createEvent('subscription.created', {
        subscriptionId: subscription.id,
        name: subscription.name,
        createdByFounderId: input.createdByFounderId,
      }),
    );
    return subscription;
  }

  async listSubscriptions(filter: SubscriptionListFilter = {}): Promise<RecurringItem[]> {
    return this.subscriptions.findMany(filter);
  }

  async getSubscription(id: string): Promise<RecurringItemWithRenewals> {
    const subscription = await this.subscriptions.findById(id);
    if (!subscription) {
      throw new NotFoundError(`Subscription ${id} does not exist`);
    }
    return subscription;
  }

  async updateSubscription(id: string, input: UpdateSubscriptionInput): Promise<RecurringItem> {
    const existing = await this.subscriptions.findById(id);
    if (!existing) {
      throw new NotFoundError(`Subscription ${id} does not exist`);
    }

    let categoryAccountId: string | undefined;
    if (input.categoryAccountCode) {
      const categoryAccount = await resolveAccountByCode(
        this.accounts,
        input.categoryAccountCode,
        'EXPENSE',
      );
      categoryAccountId = categoryAccount.id;
    }
    if (input.moneyAccountId) {
      await resolveMoneyLocation(this.moneyAccounts, this.resolver, input.moneyAccountId);
    }
    if (input.amount !== undefined && !new Prisma.Decimal(input.amount).greaterThan(0)) {
      throw new ValidationError('A subscription amount must be greater than zero');
    }

    const updated = await this.subscriptions.update(id, {
      name: input.name,
      vendorId: input.vendorId,
      categoryAccountId,
      amount: input.amount,
      cycle: input.cycle,
      moneyAccountId: input.moneyAccountId,
      owningFounderId: input.owningFounderId,
    });

    this.events.publish(
      createEvent('subscription.updated', {
        subscriptionId: updated.id,
        name: updated.name,
      }),
    );
    return updated;
  }

  async archiveSubscription(id: string): Promise<void> {
    const existing = await this.subscriptions.findById(id);
    if (!existing) {
      throw new NotFoundError(`Subscription ${id} does not exist`);
    }
    await this.subscriptions.archive(id);
    this.events.publish(createEvent('subscription.archived', { subscriptionId: id }));
  }

  async markRenewed(input: MarkRenewedInput): Promise<RecurringItem> {
    const subscription = await this.subscriptions.findById(input.recurringItemId);
    if (!subscription) {
      throw new NotFoundError(`Subscription ${input.recurringItemId} does not exist`);
    }
    if (subscription.archivedAt) {
      throw new ValidationError('Cannot renew an archived subscription');
    }

    const renewalAmount = new Prisma.Decimal(input.amount ?? subscription.amount);
    if (!renewalAmount.greaterThan(0)) {
      throw new ValidationError('A renewal amount must be greater than zero');
    }

    const { moneyAccount, moneyGLAccount } = await resolveMoneyLocation(
      this.moneyAccounts,
      this.resolver,
      input.moneyAccountId ?? subscription.moneyAccountId,
    );

    const entryDate = input.entryDate ?? new Date();
    // The period this renewal covers is the subscription's OWN
    // next-renewal date at the moment of recording, never "today" — see
    // cycle-math.ts's own reasoning for why the next date is computed
    // from this, not from `entryDate`.
    const renewalDate = subscription.nextRenewalDate;
    const newNextRenewalDate = addCycle(subscription.nextRenewalDate, subscription.cycle);

    let postedReferenceNumber = '';
    let updatedSubscription: RecurringItem | null = null;

    // Unlike registration, this is a real outflow — Trigger 3 (Two-Check
    // Rule / BR-19, Architecture SUB-03's own text) can genuinely reject
    // this if moneyAccount doesn't currently hold enough. That rejection
    // propagates as a normal thrown error, same as every other
    // EXPENSE-shaped posting in this codebase.
    let renewal: RecurringItemRenewal;
    try {
      renewal = await this.subscriptionUow.runSerializable(async (ctx) => {
        const entry = await this.journalPosting.postWithinTransaction(ctx, {
          entryType: 'EXPENSE',
          entryDate,
          createdByFounderId: input.createdByFounderId,
          reason: `Subscription renewed: ${subscription.name}`,
          lines: [
            { accountId: subscription.categoryAccountId, debit: renewalAmount },
            {
              accountId: moneyGLAccount.id,
              credit: renewalAmount,
              moneyAccountId: moneyAccount.id,
            },
          ],
        });
        postedReferenceNumber = entry.referenceNumber;

        // Renewal history is written FIRST, deliberately: if this fails,
        // nextRenewalDate below never runs either, so "no renewal history
        // row" alone is sufficient proof this whole write never happened —
        // no follow-up read of the (possibly still-mid-transaction)
        // subscription row is needed to prove it (mirrors
        // vendor-due.atomicity.test.ts's own reasoning for write ordering
        // under its Two-Check Rule test).
        const created = await ctx.recurringItemRenewalRepository.create({
          id: generateId(),
          recurringItemId: subscription.id,
          amount: renewalAmount,
          renewalDate,
          journalEntryId: entry.id,
          createdByFounderId: input.createdByFounderId,
        });

        updatedSubscription = await ctx.recurringItemRepository.update(subscription.id, {
          nextRenewalDate: newNextRenewalDate,
        });

        return created;
      });
    } catch (error) {
      // postWithinTransaction itself never maps database errors (only
      // JournalPostingService's own post()/reverse() do that) — a Two-Check
      // Rule (BR-19) rejection reaches here as a raw, untyped Postgres
      // error unless this service maps it itself, same as post()/reverse()
      // do around their own runSerializable call.
      throw rethrowKnownOrMapDatabaseError(error);
    }

    this.publishRenewalRecorded(subscription, renewal, postedReferenceNumber);
    return updatedSubscription!;
  }

  async getReminderWindowDays(): Promise<number> {
    const policy = await this.policies.findByKey(REMINDER_WINDOW_POLICY_KEY);
    if (policy && typeof policy.value === 'number') {
      return policy.value;
    }
    return DEFAULT_REMINDER_WINDOW_DAYS;
  }

  /** Best-effort, post-commit only (same rule as every other atomic-write
   * round's own publisher) — markRenewed's transaction has already
   * committed by the time this runs. journal.posted is republished so
   * Dashboard/Timeline/Audit Trail see this entry like any other normal
   * posting. */
  private publishRenewalRecorded(
    subscription: RecurringItem,
    renewal: { id: string; journalEntryId: string; amount: Prisma.Decimal },
    referenceNumber: string,
  ): void {
    try {
      this.events.publish(
        createEvent('journal.posted', {
          entryId: renewal.journalEntryId,
          referenceNumber,
          entryType: 'EXPENSE',
          createdByFounderId: subscription.createdByFounderId,
        }),
      );
      this.events.publish(
        createEvent('subscription.renewalRecorded', {
          renewalId: renewal.id,
          subscriptionId: subscription.id,
          journalEntryId: renewal.journalEntryId,
          amount: renewal.amount.toFixed(2),
        }),
      );
    } catch {
      // Deliberately swallowed — same reasoning as every other
      // post-commit publisher in this codebase.
    }
  }
}

export const subscriptionService = new SubscriptionServiceImpl();

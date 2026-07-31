import type { JournalWriteContext } from '../journal-unit-of-work/types.js';
import type { RecurringItemRepository } from '../recurring-item-repository/types.js';
import type { RecurringItemRenewalRepository } from '../recurring-item-renewal-repository/types.js';

/** Everything a subscription renewal needs, all scoped to the SAME open
 * database transaction -- extends JournalWriteContext so the exact same
 * postWithinTransaction() call Journal Posting Service already exposes
 * works unmodified here too. Mirrors PaymentWriteContext exactly, with
 * two repositories instead of one: the renewal's own history row
 * (RecurringItemRenewalRepository) AND the parent RecurringItem's
 * advanced nextRenewalDate (RecurringItemRepository) must both commit or
 * roll back together with the journal post. */
export interface SubscriptionWriteContext extends JournalWriteContext {
  recurringItemRepository: RecurringItemRepository;
  recurringItemRenewalRepository: RecurringItemRenewalRepository;
}

/**
 * A dedicated, narrowly-scoped unit of work for exactly one composed
 * atomic write: "post the journal entry a renewal represents, create the
 * renewal history row referencing it, and advance the subscription's own
 * nextRenewalDate" (founder decisions 2026-07-30: "Maintain renewal
 * history... linked to its journal entry" plus the founder's own
 * standing "keep UnitOfWork separate" instruction from every prior
 * round -- deliberately its own file, not generalized with
 * PaymentUnitOfWork or AssetUnitOfWork despite the structural
 * similarity).
 */
export interface SubscriptionUnitOfWork {
  runSerializable<T>(fn: (ctx: SubscriptionWriteContext) => Promise<T>): Promise<T>;
}

import type { RecurringCycle, RecurringItem } from '@prisma/client';
import type { RecurringItemWithRenewals } from '../../repositories/recurring-item-repository/types.js';

export interface CreateSubscriptionInput {
  name: string;
  /** Optional (founder decision 2026-07-30) — a subscription may exist
   * with or without a linked Vendor. */
  vendorId?: string | null;
  categoryAccountCode: string;
  amount: string | number;
  cycle: RecurringCycle;
  /** Founder-supplied, never computed or defaulted — same "do not assume
   * a default" discipline as Bill.dueDate (founder decision 2026-07-23). */
  nextRenewalDate: Date;
  moneyAccountId: string;
  owningFounderId: string;
  createdByFounderId: string;
}

export interface UpdateSubscriptionInput {
  name?: string;
  vendorId?: string | null;
  categoryAccountCode?: string;
  amount?: string | number;
  cycle?: RecurringCycle;
  moneyAccountId?: string;
  owningFounderId?: string;
}

export interface SubscriptionListFilter {
  includeArchived?: boolean;
  vendorId?: string;
}

export interface MarkRenewedInput {
  recurringItemId: string;
  /** Defaults to the subscription's own registered `amount` when omitted
   * — independently entered, may differ (e.g. a price increase). */
  amount?: string | number;
  /** Defaults to the subscription's own registered `moneyAccountId` when
   * omitted. */
  moneyAccountId?: string;
  createdByFounderId: string;
  /** The journal entry's own date — defaults to now. */
  entryDate?: Date;
}

/**
 * Subscriptions & Renewals Register (Architecture §15, founder decisions
 * 2026-07-30). Registration is metadata-only — no ledger write — mirroring
 * Bill/Invoice exactly; a subscription's own first ledger-writing event is
 * its first `markRenewed` call, not its creation. "Lapsed" is never
 * computed here — no status enum exists (founder decision: "Lapsed is
 * computed from nextRenewalDate at runtime"), and the runtime that
 * computes it is the frontend, given only `nextRenewalDate` and
 * `getReminderWindowDays()`'s own value, the same "today" the frontend
 * already computes for the Profit & Loss Report's own default period.
 */
export interface SubscriptionService {
  createSubscription(input: CreateSubscriptionInput): Promise<RecurringItem>;
  listSubscriptions(filter?: SubscriptionListFilter): Promise<RecurringItem[]>;
  getSubscription(id: string): Promise<RecurringItemWithRenewals>;
  updateSubscription(id: string, input: UpdateSubscriptionInput): Promise<RecurringItem>;
  archiveSubscription(id: string): Promise<void>;
  markRenewed(input: MarkRenewedInput): Promise<RecurringItem>;
  /** Policy `subscription_reminder_window_days` (founder decision
   * 2026-07-30, default 14) — this service's own first real read of the
   * Policy repository. */
  getReminderWindowDays(): Promise<number>;
}

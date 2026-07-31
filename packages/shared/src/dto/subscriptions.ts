import type { IsoDateString, MoneyString } from '../common.js';
import type { RecurringCycle } from '../enums.js';

/** Subscriptions & Renewals Register (Architecture §15, founder decisions
 * 2026-07-30). V1 scope: register, renewal (one-tap, founder-initiated),
 * in-app reminder highlighting only, renewal history. No status enum —
 * "lapsed" is never part of this DTO; the frontend computes it live from
 * `nextRenewalDate` and the reminder window returned alongside the list
 * (`SubscriptionListResponseDto.reminderWindowDays`), the same "today" it
 * already computes for the Profit & Loss Report's own default period. */

export interface SubscriptionDto {
  id: string;
  name: string;
  /** Optional (founder decision: a subscription may exist with or
   * without a linked Vendor). */
  vendorId: string | null;
  categoryAccountId: string;
  /** The expected/registered amount — a renewal's own actual amount can
   * differ (e.g. a price increase). */
  amount: MoneyString;
  cycle: RecurringCycle;
  nextRenewalDate: IsoDateString;
  moneyAccountId: string;
  owningFounderId: string;
  createdByFounderId: string;
  archivedAt: IsoDateString | null;
  createdAt: IsoDateString;
}

export interface SubscriptionRenewalDto {
  id: string;
  amount: MoneyString;
  /** The renewal period this payment covers (the subscription's own
   * `nextRenewalDate` at the moment it was recorded) — not necessarily
   * the same date the journal entry itself was posted on. */
  renewalDate: IsoDateString;
  journalEntryId: string;
  createdByFounderId: string;
  createdAt: IsoDateString;
}

export interface SubscriptionWithRenewalsDto extends SubscriptionDto {
  renewals: SubscriptionRenewalDto[];
}

/** One round trip: the list plus the Policy value needed to classify
 * "due soon" — mirrors Dashboard's own composition pattern, so the
 * frontend never needs a second call just to render highlighting. */
export interface SubscriptionListResponseDto {
  items: SubscriptionDto[];
  reminderWindowDays: number;
}

export interface CreateSubscriptionInputDto {
  name: string;
  vendorId?: string | null;
  categoryAccountCode: string;
  amount: string;
  cycle: RecurringCycle;
  /** YYYY-MM-DD, founder-supplied — never computed or defaulted. */
  nextRenewalDate: string;
  moneyAccountId: string;
  owningFounderId: string;
}

/** Metadata edits only — `nextRenewalDate` is never editable here, only
 * ever advanced by the atomic "Mark as Renewed" action. */
export interface UpdateSubscriptionInputDto {
  name?: string;
  vendorId?: string | null;
  categoryAccountCode?: string;
  amount?: string;
  cycle?: RecurringCycle;
  moneyAccountId?: string;
  owningFounderId?: string;
}

export interface MarkRenewedInputDto {
  /** Defaults to the subscription's own registered amount when omitted. */
  amount?: string;
  /** Defaults to the subscription's own registered Money Location when
   * omitted. */
  moneyAccountId?: string;
  /** YYYY-MM-DD; defaults to today. */
  entryDate?: string;
}

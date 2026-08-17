import type { Prisma } from '@prisma/client';

/**
 * ══════════════════════════════════════════════════════════════════════
 *  The payment calendar (FR-86) — what you owe and when, set against the
 *  money you will have.
 * ══════════════════════════════════════════════════════════════════════
 *
 * Nothing in this product looked forward before this. Every existing
 * money surface answers a question about the past — what is my balance,
 * how late is this, what did I spend — and a founder deciding whether to
 * pay a supplier on Thursday was answering that from memory.
 *
 * ── The distinction this whole module is built around ───────────────────
 *
 * Money already in a bank account is a FACT. Money a customer has promised
 * is a GUESS, and it is a guess whether or not it is written on an invoice.
 * A calendar that adds the two into one confident figure is the reason a
 * founder promises a payment they cannot make, so this module never
 * produces that figure:
 *
 *  - every entry carries a `basis` of RECORDED or EXPECTED;
 *  - the running balance is computed TWICE, once counting only money that
 *    exists (`moneyLeftIfNobodyPaysYou`) and once counting promises too
 *    (`moneyLeftIfEveryonePays`);
 *  - `shortfall` is decided on the first of those two, never the second.
 *
 * The two figures being separate fields, rather than one field and a flag,
 * is deliberate: a client that wants to show the optimistic number has to
 * name it, and a client that renders the pessimistic one cannot
 * accidentally be showing the other.
 *
 * ── Why every figure is here and not in the browser (A6) ────────────────
 *
 * A calendar is precisely the screen a browser is tempted to add up: the
 * inputs are small, the arithmetic is obvious, and the totals are right
 * there in the rows. Every sum, every running balance and the shortfall
 * verdict are decided here. The client formats and lays out; it never adds.
 *
 * ── What this module does NOT compute ───────────────────────────────────
 *
 * It re-derives nothing. Bill balances and overdue flags come from Vendor
 * Due, invoice balances from Client Due, renewal dates from Subscriptions'
 * own `addCycle`, repayment plans from the Loan schedule, and money-location
 * balances from Money Account Service. This module decides only WHICH of
 * those land in the window, HOW they order in time, and WHAT the reader is
 * allowed to treat as certain.
 */

/**
 * RECORDED — an amount and a date that already exist as a record somebody
 * agreed to: a bill's face value and its supplier-agreed due date, a loan
 * agreement's repayment schedule, a subscription's own registered next
 * renewal date.
 *
 * EXPECTED — an amount or a date this service worked out: a subscription
 * renewal beyond the next one (the date is `addCycle`'s, not the founder's),
 * and every incoming receipt, because a customer paying on the day they
 * were asked to is a hope and not a record.
 */
export type PaymentCalendarBasis = 'RECORDED' | 'EXPECTED';

export type MoneyOutKind = 'BILL' | 'SUBSCRIPTION_RENEWAL' | 'LOAN_REPAYMENT';

export interface MoneyOutEntry {
  /** Stable across calls for the same underlying obligation. A projected
   * renewal appends its own date, because one subscription can produce
   * several rows in one window and they are not the same payment. */
  id: string;
  kind: MoneyOutKind;
  dueDate: Date;
  /** Who is owed — the supplier, the service, the lender. */
  name: string;
  /** The second line: what this is and anything the reader must know about
   * how sure it is. Written here, never assembled in a component. */
  detail: string;
  /** Always a positive magnitude. Direction is carried by which list the
   * entry is in, never by a sign — a reader scanning a column of amounts
   * should not have to parse minus signs to see what is leaving. */
  amount: Prisma.Decimal;
  basis: PaymentCalendarBasis;
  /** Its due date has already passed and it is still outstanding. */
  overdue: boolean;
  /** Where to go and do something about it. */
  href: string;
}

/** Money coming in. `basis` is the literal `'EXPECTED'` and not the wider
 * union on purpose: there is no such thing as a recorded future receipt,
 * and the type is where that is said so no future edit can quietly add
 * one. */
export interface MoneyInEntry {
  id: string;
  dueDate: Date;
  name: string;
  detail: string;
  amount: Prisma.Decimal;
  basis: 'EXPECTED';
  overdue: boolean;
  href: string;
}

export interface MoneyLocationBalance {
  id: string;
  name: string;
  balance: Prisma.Decimal;
}

/** The one figure on this screen that is not a projection at all. Listed
 * per location as well as totalled, so a reader who doubts the total can
 * check it against the balances they already know. */
export interface MoneyYouHaveNow {
  total: Prisma.Decimal;
  locations: MoneyLocationBalance[];
}

/**
 * One week of the window.
 *
 * Weeks, not months, and the reason is the failure a monthly calendar
 * hides: a month that takes ৳ 400,000 out on the 3rd and brings ৳ 500,000
 * in on the 28th nets to a comfortable positive, and the business is still
 * unable to pay anyone on the 3rd. The question a payment calendar exists
 * to answer is a within-month question.
 *
 * The weeks are anchored to the window's own start date rather than to
 * Mondays: "the next seven days, then the seven after that" is the
 * question being asked, and a Monday anchor would open the calendar with a
 * stub week of one or two days.
 */
export interface CalendarWeek {
  startDate: Date;
  /** Inclusive, at the last millisecond of the day — so a reader and a
   * range check agree about whether something due "on the 23rd" is in. */
  endDate: Date;
  goingOut: Prisma.Decimal;
  comingInExpected: Prisma.Decimal;
  /**
   * What is left at the end of this week counting ONLY money that already
   * exists, minus everything going out. No promised receipt is in this
   * figure. It can go negative, and when it does that is the calendar
   * saying something true.
   */
  moneyLeftIfNobodyPaysYou: Prisma.Decimal;
  /** The same running figure if every outstanding invoice is settled on
   * the day it was due. A projection, named as one, and never the figure
   * `shortfall` is decided from. */
  moneyLeftIfEveryonePays: Prisma.Decimal;
}

/**
 * The first week the money runs out, counting only money that exists.
 *
 * `null` means it never does inside the window — which is a different
 * statement from "you are fine", and the calendar's own limitations say so.
 */
export interface Shortfall {
  weekStartDate: Date;
  weekEndDate: Date;
  /** A positive magnitude — "৳ 2,300 short", never "-৳ 2,300" (N-03). */
  shortBy: Prisma.Decimal;
  /**
   * Whether the optimistic running figure covers that same week. True is
   * NOT reassurance and the copy that renders it must not read as any: it
   * means the gap closes only if everyone who owes you pays on the day
   * they were asked to.
   */
  coveredIfEveryonePays: boolean;
}

export interface PaymentCalendar {
  generatedAt: Date;
  from: Date;
  to: Date;
  moneyYouHaveNow: MoneyYouHaveNow;
  totalGoingOut: Prisma.Decimal;
  /** The part of `totalGoingOut` that is a record somebody agreed to. */
  totalGoingOutRecorded: Prisma.Decimal;
  /** The part this service worked out. `Recorded + Expected` is exactly
   * `totalGoingOut` — both are published so a reader is never asked to
   * subtract to find out how much of a total was a guess. */
  totalGoingOutExpected: Prisma.Decimal;
  /** Of the above, what was already past its due date before the window
   * opened. Not a separate addend — a subset, and the copy says so. */
  totalAlreadyOverdue: Prisma.Decimal;
  totalComingInExpected: Prisma.Decimal;
  weeks: CalendarWeek[];
  /** Every obligation in the window, earliest first. */
  moneyOut: MoneyOutEntry[];
  moneyIn: MoneyInEntry[];
  shortfall: Shortfall | null;
  /** What this calendar cannot tell you. Present on every response, never
   * only on a bad one — the same discipline the Verification Report
   * already applies, and for the same reason: a forward-looking figure
   * that overstates its own reach is worse than none, because it is acted
   * on. */
  limitations: string[];
}

export interface PaymentCalendarWindow {
  /** Defaults to the current UTC day. */
  from?: Date;
  /** Defaults to 90 days after `from`. */
  to?: Date;
}

export interface PaymentCalendarService {
  getCalendar(window?: PaymentCalendarWindow): Promise<PaymentCalendar>;
}

import { request } from '../http.js';

/**
 * The payment calendar (FR-86) — what you owe and when, set against the
 * money you will have.
 *
 * ── Every figure below arrives computed (A6) ────────────────────────────
 *
 * A calendar is exactly the screen a browser is tempted to add up: the rows
 * are right there and the arithmetic looks obvious. Nothing in this SDK or
 * the page above it sums, subtracts or compares a figure. The weekly
 * totals, both running balances and the shortfall verdict are decided in
 * `PaymentCalendarService` and are rendered verbatim, so this screen and
 * any other caller of the same endpoint can never disagree about when the
 * money runs out.
 *
 * ── The one distinction the whole screen is built around ────────────────
 *
 * Money already in a bank account is a fact. Money a customer has promised
 * is a guess. The API never sums them, and the two are separate fields all
 * the way down: `moneyYouHaveNow` holds only balances, every entry carries
 * a `basis`, and each week carries two running balances rather than one
 * with a caveat attached. A component that wants to show the optimistic
 * figure has to name it.
 *
 * Shapes are hand-kept against `apps/api/src/api-contracts/payment-calendar
 * .ts`, which declares its own Zod schemas rather than adding to
 * `packages/shared` — the same self-contained arrangement the Verification
 * Report already uses, for the same reason (several workstreams are in the
 * shared files at once). Reported upstream; the module moves into
 * `@nfos/shared` as one mechanical change when those files are quiet.
 *
 * Not yet exported from `src/api/index.ts`, which is serialised through the
 * team lead. The line to add is in this task's report.
 */

/**
 * RECORDED — an amount and a date somebody agreed to: a bill's face value
 * and its supplier-agreed due date, a loan agreement's repayment schedule,
 * a subscription's own registered next renewal date.
 *
 * EXPECTED — an amount or a date the server worked out: a renewal beyond
 * the next one, and every incoming receipt, because a customer paying on
 * the day they were asked to is a hope and not a record.
 */
export type PaymentCalendarBasis = 'RECORDED' | 'EXPECTED';

export type MoneyOutKind = 'BILL' | 'SUBSCRIPTION_RENEWAL' | 'LOAN_REPAYMENT';

export interface MoneyOutEntryDto {
  id: string;
  kind: MoneyOutKind;
  dueDate: string;
  /** Who is owed — the supplier, the service, the lender. */
  name: string;
  /** The second line, written by the server: what this is, and anything
   * the reader has to know about how sure it is. */
  detail: string;
  /** Always a positive magnitude — direction is carried by which list an
   * entry is in, never by a sign. */
  amount: string;
  basis: PaymentCalendarBasis;
  overdue: boolean;
  href: string;
}

/** `basis` is the literal, not the union: there is no such thing as a
 * recorded future receipt, and the type is where that is said. */
export interface MoneyInEntryDto {
  id: string;
  dueDate: string;
  name: string;
  detail: string;
  amount: string;
  basis: 'EXPECTED';
  overdue: boolean;
  href: string;
}

export interface MoneyLocationBalanceDto {
  id: string;
  name: string;
  balance: string;
}

/** The one figure on this screen that is not a projection. */
export interface MoneyYouHaveNowDto {
  total: string;
  locations: MoneyLocationBalanceDto[];
}

export interface CalendarWeekDto {
  startDate: string;
  /** Inclusive, at the last millisecond of the day. */
  endDate: string;
  goingOut: string;
  comingInExpected: string;
  /** What is left at the end of this week counting only money that already
   * exists. Goes negative, and when it does that is the calendar working. */
  moneyLeftIfNobodyPaysYou: string;
  /** The same running figure if every outstanding invoice is settled on the
   * day it was due. A projection, and never what the shortfall is decided
   * from. */
  moneyLeftIfEveryonePays: string;
}

export interface ShortfallDto {
  weekStartDate: string;
  weekEndDate: string;
  /** A positive magnitude — "৳ 2,300 short", never "-৳ 2,300" (N-03). */
  shortBy: string;
  /** True is NOT reassurance: it means the gap closes only if everyone who
   * owes you pays on the day they were asked to. */
  coveredIfEveryonePays: boolean;
}

export interface PaymentCalendarDto {
  generatedAt: string;
  from: string;
  to: string;
  moneyYouHaveNow: MoneyYouHaveNowDto;
  totalGoingOut: string;
  totalGoingOutRecorded: string;
  totalGoingOutExpected: string;
  /** A SUBSET of `totalGoingOut`, never a separate addend. */
  totalAlreadyOverdue: string;
  totalComingInExpected: string;
  weeks: CalendarWeekDto[];
  moneyOut: MoneyOutEntryDto[];
  moneyIn: MoneyInEntryDto[];
  shortfall: ShortfallDto | null;
  /** What this calendar cannot tell you. Present on every response, and
   * rendered every time — including when there is nothing due, which is
   * exactly when a reader is most likely to take an empty screen for a
   * clean bill of health. */
  limitations: string[];
}

export interface PaymentCalendarQuery {
  /** `YYYY-MM-DD`. Defaults server-side to today (UTC). */
  from?: string;
  /** `YYYY-MM-DD`. Defaults server-side to 90 days after `from`. */
  to?: string;
}

export function getPaymentCalendar(query: PaymentCalendarQuery = {}): Promise<PaymentCalendarDto> {
  return request<PaymentCalendarDto>('/payment-calendar', {
    query: { from: query.from, to: query.to },
  });
}

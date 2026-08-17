import { Prisma } from '@prisma/client';
import { clientDueService } from '../client-due-service/client-due.service.js';
import type { ClientDueService } from '../client-due-service/types.js';
import { loanService } from '../loan-service/loan.service.js';
import type { LoanService } from '../loan-service/types.js';
import { moneyAccountService } from '../money-account-service/money-account.service.js';
import type { MoneyAccountService } from '../money-account-service/types.js';
import { subscriptionService } from '../subscription-service/subscription.service.js';
import type { SubscriptionService } from '../subscription-service/types.js';
import { addCycle } from '../subscription-service/cycle-math.js';
import { vendorDueService } from '../vendor-due-service/vendor-due.service.js';
import type { VendorDueService } from '../vendor-due-service/types.js';
import type {
  CalendarWeek,
  MoneyInEntry,
  MoneyOutEntry,
  MoneyYouHaveNow,
  PaymentCalendar,
  PaymentCalendarService,
  PaymentCalendarWindow,
  Shortfall,
} from './types.js';

const ZERO = new Prisma.Decimal(0);
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DAYS_PER_WEEK = 7;
const DEFAULT_WINDOW_DAYS = 90;

/**
 * A window is bounded so a bad `to` cannot make one request walk a decade
 * of weeks. 53 weeks covers a full year, which is the longest window any
 * subscription cycle (YEARLY) needs to show even once.
 */
const MAX_WEEKS = 53;

/** One subscription cannot produce more than this many rows in one window.
 * At MONTHLY, 24 covers two years — past the `MAX_WEEKS` cap already, so
 * this is a belt-and-braces bound on the projection loop, not a business
 * rule anybody will meet. */
const MAX_PROJECTED_RENEWALS = 24;

/**
 * The payment calendar (FR-86). See `types.ts` for the design and the one
 * rule the whole module exists to hold: a fact and a projection never end
 * up in the same figure.
 *
 * ── What this reuses rather than re-derives ─────────────────────────────
 *
 * Every input already had an owner and every owner is called, not copied:
 *
 *   Vendor Due          bill balances, and whether a bill is overdue
 *   Client Due          invoice balances, and whether an invoice is overdue
 *   Subscriptions       `addCycle`, the cycle arithmetic including its
 *                       end-of-month clamping (Jan 31 → Feb 28)
 *   Loan Service        the repayment schedule the loan agreement fixes
 *   Money Accounts      live balances, themselves read from Balance Engine
 *
 * Nothing here re-implements a bucket, a cycle or a balance. This service
 * decides which of those fall inside a window, where they sit in time, and
 * what the reader may treat as certain — and that is all it decides.
 */
export class PaymentCalendarServiceImpl implements PaymentCalendarService {
  constructor(
    private readonly vendorDue: VendorDueService = vendorDueService,
    private readonly clientDue: ClientDueService = clientDueService,
    private readonly subscriptions: SubscriptionService = subscriptionService,
    private readonly loans: LoanService = loanService,
    private readonly moneyAccounts: MoneyAccountService = moneyAccountService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async getCalendar(window: PaymentCalendarWindow = {}): Promise<PaymentCalendar> {
    const generatedAt = this.now();
    const from = startOfUtcDay(window.from ?? generatedAt);
    const to = endOfUtcDay(window.to ?? addUtcDays(from, DEFAULT_WINDOW_DAYS - 1));

    // Read every source concurrently. None of them depends on another, and
    // the calendar is a single screen's worth of data — serialising five
    // independent reads would make it feel slow for no reason.
    const [moneyYouHaveNow, bills, renewals, repayments, moneyIn] = await Promise.all([
      this.readMoneyYouHaveNow(),
      this.readBills(to),
      this.readSubscriptionRenewals(from, to),
      this.readLoanRepayments(from, to),
      this.readExpectedReceipts(to),
    ]);

    const moneyOut = [...bills, ...renewals, ...repayments].sort(byDueDate);
    moneyIn.sort(byDueDate);

    const weeks = buildWeeks(from, to, moneyYouHaveNow.total, moneyOut, moneyIn);

    return {
      generatedAt,
      from,
      to,
      moneyYouHaveNow,
      totalGoingOut: sum(moneyOut),
      totalGoingOutRecorded: sum(moneyOut.filter((entry) => entry.basis === 'RECORDED')),
      totalGoingOutExpected: sum(moneyOut.filter((entry) => entry.basis === 'EXPECTED')),
      totalAlreadyOverdue: sum(moneyOut.filter((entry) => entry.overdue)),
      totalComingInExpected: sum(moneyIn),
      weeks,
      moneyOut,
      moneyIn,
      shortfall: findShortfall(weeks),
      // Copied, not shared: the constant is this module's own and a caller
      // that sorted or spliced the array it was handed would edit it for
      // every future response in the process.
      limitations: [...LIMITATIONS],
    };
  }

  /** The only figure on this screen that is not a projection. */
  private async readMoneyYouHaveNow(): Promise<MoneyYouHaveNow> {
    const locations = await this.moneyAccounts.list();
    return {
      total: locations.reduce((running, location) => running.plus(location.balance), ZERO),
      locations: locations.map((location) => ({
        id: location.id,
        name: location.name,
        balance: location.balance,
      })),
    };
  }

  /**
   * Bills with something still outstanding, due at or before the window's
   * end.
   *
   * A bill whose due date has already passed IS included, because the money
   * is owed now and Vendor Due can tell us it is still unpaid — the
   * outstanding balance is a fact, not an inference. It is dated at its real
   * due date and flagged `overdue`; `buildWeeks` puts it in the first week,
   * which is when it has to be dealt with.
   */
  private async readBills(to: Date): Promise<MoneyOutEntry[]> {
    const report = await this.vendorDue.getVendorDueReport();
    const entries: MoneyOutEntry[] = [];

    for (const vendorDue of report.vendors) {
      for (const due of vendorDue.bills) {
        if (due.outstandingAmount.lessThanOrEqualTo(ZERO)) continue;
        if (due.bill.dueDate.getTime() > to.getTime()) continue;

        entries.push({
          id: `bill:${due.bill.id}`,
          kind: 'BILL',
          dueDate: due.bill.dueDate,
          name: vendorDue.vendor.name,
          detail: due.overdue
            ? `Bill ${due.bill.billNumber} — already past the date it was due, and still unpaid.`
            : `Bill ${due.bill.billNumber} — the amount still unpaid on it.`,
          amount: due.outstandingAmount,
          basis: 'RECORDED',
          overdue: due.overdue,
          href: `/bills/${due.bill.id}`,
        });
      }
    }

    return entries;
  }

  /**
   * Subscription renewals.
   *
   * The FIRST occurrence is the subscription's own stored `nextRenewalDate`
   * — a date the founder set, so it is RECORDED. Every occurrence after it
   * is a date this service worked out with `addCycle`, so it is EXPECTED,
   * and it says so on the row. The distinction is not pedantry: the third
   * renewal in a 90-day window is a guess about a service the founder may
   * cancel next week, and it must not sit in a total the reader reads as
   * committed.
   *
   * A renewal date already in the past means the subscription was never
   * marked as renewed. That is worth showing, not hiding: either the charge
   * went out and was not recorded, or it is about to. It appears once, at
   * its real date, flagged `overdue` — never once per missed cycle, which
   * would invent charges nobody can evidence.
   *
   * `amount` is the registered amount, which a real renewal may differ from
   * (the schema says so outright). That is stated on every row.
   */
  private async readSubscriptionRenewals(from: Date, to: Date): Promise<MoneyOutEntry[]> {
    const subscriptions = await this.subscriptions.listSubscriptions();
    const entries: MoneyOutEntry[] = [];

    for (const subscription of subscriptions) {
      let date = startOfUtcDay(subscription.nextRenewalDate);
      let occurrence = 0;

      // The stored date is in the past: show it once as overdue, then jump
      // the projection up to the window without emitting the cycles in
      // between.
      if (date.getTime() < from.getTime()) {
        entries.push(
          renewalEntry(subscription, date, { basis: 'RECORDED', overdue: true, projected: false }),
        );
        while (date.getTime() < from.getTime() && occurrence < MAX_PROJECTED_RENEWALS) {
          date = addCycle(date, subscription.cycle);
          occurrence += 1;
        }
      }

      while (date.getTime() <= to.getTime() && occurrence < MAX_PROJECTED_RENEWALS) {
        const projected = occurrence > 0;
        entries.push(
          renewalEntry(subscription, date, {
            basis: projected ? 'EXPECTED' : 'RECORDED',
            overdue: false,
            projected,
          }),
        );
        date = addCycle(date, subscription.cycle);
        occurrence += 1;
      }
    }

    return entries;
  }

  /**
   * Loan repayments the agreement requires inside the window.
   *
   * ── The one place this calendar deliberately shows less ─────────────────
   *
   * Only rows due INSIDE the window appear. A schedule row whose date has
   * already passed is left out, and the reason is that nothing in the
   * schedule records whether that repayment was made: `LoanSchedule.status`
   * tracks whether the period's INTEREST was recognised, which is a
   * different event from the founder sending the lender money
   * (`recordRepayment` writes no schedule row at all). Showing a past row
   * would therefore claim money is still owed when it may have been repaid
   * months ago, which is the one direction of error a payment calendar must
   * never make. Reported upstream as an API gap — see `limitations`.
   *
   * Every row in the window is RECORDED: a repayment schedule is a contract,
   * not a projection, which is the whole reason it is stored rather than
   * derived.
   */
  private async readLoanRepayments(from: Date, to: Date): Promise<MoneyOutEntry[]> {
    const loans = await this.loans.listLoans();
    const withSchedules = await Promise.all(loans.map((loan) => this.loans.getLoan(loan.id)));
    const entries: MoneyOutEntry[] = [];

    for (const { loan, schedule } of withSchedules) {
      for (const row of schedule) {
        const dueDate = startOfUtcDay(row.dueDate);
        if (dueDate.getTime() < from.getTime()) continue;
        if (dueDate.getTime() > to.getTime()) continue;

        const amount = row.principalPortion.plus(row.interestPortion);
        if (amount.lessThanOrEqualTo(ZERO)) continue;

        entries.push({
          id: `loan-schedule:${row.id}`,
          kind: 'LOAN_REPAYMENT',
          dueDate,
          name: loan.lenderName,
          // The amount is a field, not a sentence. Money is typeset by the
          // client (symbol, lakh/crore grouping) and a second copy of the
          // figure inside prose would be the one that renders unformatted.
          detail: `Repayment ${row.periodNumber} of your loan agreement — part of what you borrowed, plus the charge for borrowing it.`,
          amount,
          basis: 'RECORDED',
          overdue: false,
          href: `/loans/${loan.id}`,
        });
      }
    }

    return entries;
  }

  /**
   * Money you have invoiced and not been paid for, dated at the day you
   * asked to be paid.
   *
   * Every one of these is EXPECTED and the type will not let it be anything
   * else. An invoice is evidence that you asked; it is not evidence that
   * anyone will pay, and the further past its date it is the less it is
   * evidence of.
   */
  private async readExpectedReceipts(to: Date): Promise<MoneyInEntry[]> {
    const report = await this.clientDue.getClientDueReport();
    const entries: MoneyInEntry[] = [];

    for (const clientDue of report.clients) {
      for (const due of clientDue.invoices) {
        if (due.outstandingAmount.lessThanOrEqualTo(ZERO)) continue;
        if (due.invoice.dueDate.getTime() > to.getTime()) continue;

        entries.push({
          id: `invoice:${due.invoice.id}`,
          dueDate: due.invoice.dueDate,
          name: clientDue.client.name,
          detail: due.overdue
            ? `Invoice ${due.invoice.invoiceNumber} — you asked to be paid before now and have not been. Money this old is the least likely to arrive.`
            : `Invoice ${due.invoice.invoiceNumber} — the amount still owed to you, if it is paid on the day you asked for.`,
          amount: due.outstandingAmount,
          basis: 'EXPECTED',
          overdue: due.overdue,
          href: `/invoices/${due.invoice.id}`,
        });
      }
    }

    return entries;
  }
}

/**
 * What this calendar cannot tell you.
 *
 * On every response, never only on a bad one — the same discipline the
 * Verification Report already applies (AC-078, FR-63). A forward-looking
 * screen is believed and acted on, so the sentences that bound it belong
 * beside the figures and not in a help page nobody opens.
 *
 * Every one of these is a real, named limit of the data behind the screen,
 * not a disclaimer. Vocabulary is Simple-mode (V-01) because this is a
 * Simple-mode surface and these strings are rendered verbatim.
 */
const LIMITATIONS: readonly string[] = [
  'Only money you have written down is here. A payment nobody recorded — a rent day, a salary, a tax bill — does not appear, and this calendar cannot know it is missing.',
  'Money coming in is what you asked for, not what you will get. Every incoming amount is shown separately from the money you already have, and is never added into it.',
  'Repayments on a loan are what your agreement requires on each date. A repayment you have already made is not tracked against its date yet, so only dates still ahead are shown.',
  'A renewal amount is the one you registered. The real charge can differ, and a renewal beyond the next one is this app working the date out, not a date you set.',
  'Money already past its due date is counted in the first week, because that is when it has to be dealt with — not on the day it was originally due.',
];

interface RenewalFlags {
  basis: 'RECORDED' | 'EXPECTED';
  overdue: boolean;
  projected: boolean;
}

function renewalEntry(
  subscription: { id: string; name: string; amount: Prisma.Decimal },
  date: Date,
  flags: RenewalFlags,
): MoneyOutEntry {
  const detail = flags.overdue
    ? `${subscription.name} was due to renew on this date and has not been marked as renewed. Either the charge went out and nobody wrote it down, or it is still coming.`
    : flags.projected
      ? `${subscription.name} — this app worked the date out from the renewal cycle. The amount is the one you registered; the real charge can differ.`
      : `${subscription.name} renews on this date, for the amount you registered. The real charge can differ.`;

  return {
    // The date is part of the id: one subscription produces several rows in
    // a window and they are different payments, so they must not collide.
    id: `subscription:${subscription.id}:${toDateKey(date)}`,
    kind: 'SUBSCRIPTION_RENEWAL',
    dueDate: date,
    name: subscription.name,
    detail,
    amount: subscription.amount,
    basis: flags.basis,
    overdue: flags.overdue,
    href: `/subscriptions/${subscription.id}`,
  };
}

/**
 * The weeks, and the two running balances.
 *
 * Both run from the SAME starting figure — the money that actually exists —
 * and differ only in whether promised receipts are added along the way.
 * Starting the optimistic line from a different base would make the two
 * incomparable, and the point of publishing both is that a reader can see
 * exactly how much of the difference is hope.
 */
function buildWeeks(
  from: Date,
  to: Date,
  openingBalance: Prisma.Decimal,
  moneyOut: readonly MoneyOutEntry[],
  moneyIn: readonly MoneyInEntry[],
): CalendarWeek[] {
  const bounds: { startDate: Date; endDate: Date }[] = [];
  let cursor = from;
  while (cursor.getTime() <= to.getTime() && bounds.length < MAX_WEEKS) {
    const naturalEnd = endOfUtcDay(addUtcDays(cursor, DAYS_PER_WEEK - 1));
    const endDate = naturalEnd.getTime() > to.getTime() ? to : naturalEnd;
    bounds.push({ startDate: cursor, endDate });
    cursor = addUtcDays(startOfUtcDay(endDate), 1);
  }

  const goingOut = bounds.map(() => ZERO);
  const comingIn = bounds.map(() => ZERO);

  for (const entry of moneyOut) {
    const index = weekIndexFor(entry.dueDate, from, bounds.length);
    goingOut[index] = goingOut[index]!.plus(entry.amount);
  }
  for (const entry of moneyIn) {
    const index = weekIndexFor(entry.dueDate, from, bounds.length);
    comingIn[index] = comingIn[index]!.plus(entry.amount);
  }

  let pessimistic = openingBalance;
  let optimistic = openingBalance;

  return bounds.map((bound, index) => {
    const out = goingOut[index]!;
    const inward = comingIn[index]!;
    pessimistic = pessimistic.minus(out);
    optimistic = optimistic.plus(inward).minus(out);
    return {
      startDate: bound.startDate,
      endDate: bound.endDate,
      goingOut: out,
      comingInExpected: inward,
      moneyLeftIfNobodyPaysYou: pessimistic,
      moneyLeftIfEveryonePays: optimistic,
    };
  });
}

/**
 * Which week an entry belongs to.
 *
 * Anything dated before the window opens lands in week 0. That is not a
 * rounding convenience: an overdue bill is money owed *today*, and putting
 * it on a date in the past would leave it out of every running balance and
 * out of the shortfall — which is precisely the bill most likely to cause
 * one.
 */
function weekIndexFor(date: Date, from: Date, weekCount: number): number {
  const days = Math.floor((startOfUtcDay(date).getTime() - from.getTime()) / MS_PER_DAY);
  if (days < 0) return 0;
  return Math.min(Math.floor(days / DAYS_PER_WEEK), weekCount - 1);
}

/**
 * Decided on the pessimistic line, always.
 *
 * A shortfall found on the optimistic line would only fire once the
 * business was already in trouble even assuming every customer paid on
 * time, which is a warning that arrives far too late to act on.
 */
function findShortfall(weeks: readonly CalendarWeek[]): Shortfall | null {
  const week = weeks.find((candidate) => candidate.moneyLeftIfNobodyPaysYou.lessThan(ZERO));
  if (!week) return null;
  return {
    weekStartDate: week.startDate,
    weekEndDate: week.endDate,
    shortBy: week.moneyLeftIfNobodyPaysYou.negated(),
    coveredIfEveryonePays: week.moneyLeftIfEveryonePays.greaterThanOrEqualTo(ZERO),
  };
}

function sum(entries: readonly { amount: Prisma.Decimal }[]): Prisma.Decimal {
  return entries.reduce((running, entry) => running.plus(entry.amount), ZERO);
}

function byDueDate(a: { dueDate: Date }, b: { dueDate: Date }): number {
  return a.dueDate.getTime() - b.dueDate.getTime();
}

// ── UTC date arithmetic ──────────────────────────────────────────────────
//
// Every boundary below is pinned to UTC. A due date is stored as a bare
// date at UTC midnight, and letting the server's own zone decide would put
// a payment due on the 1st into the week that ended on the 31st on any host
// west of Greenwich — which is a calendar that is wrong about the one thing
// it exists to be right about.

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function endOfUtcDay(date: Date): Date {
  return new Date(startOfUtcDay(date).getTime() + MS_PER_DAY - 1);
}

function addUtcDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MS_PER_DAY);
}

/** `2026-09-17` — the stable, zone-free part of an entry id. */
function toDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export const paymentCalendarService = new PaymentCalendarServiceImpl();

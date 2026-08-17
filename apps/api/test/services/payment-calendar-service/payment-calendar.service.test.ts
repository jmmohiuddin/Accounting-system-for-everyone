import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { PaymentCalendarServiceImpl } from '../../../src/services/payment-calendar-service/payment-calendar.service.js';
import {
  PaymentCalendarDtoSchema,
  toPaymentCalendarDto,
} from '../../../src/api-contracts/payment-calendar.js';
import type { ClientDueService } from '../../../src/services/client-due-service/types.js';
import type { LoanService } from '../../../src/services/loan-service/types.js';
import type { MoneyAccountService } from '../../../src/services/money-account-service/types.js';
import type { SubscriptionService } from '../../../src/services/subscription-service/types.js';
import type { VendorDueService } from '../../../src/services/vendor-due-service/types.js';

/**
 * The payment calendar (FR-86).
 *
 * Every source is stubbed, on purpose and for the same reason
 * `attention.test.ts` stubs its own: this service computes no balance, no
 * due date and no aging bucket — each of those is owned by a service with
 * its own live-database tests. What it DECIDES is which obligations fall in
 * a window, where they sit in time, what a reader is allowed to treat as
 * certain, and when to say the money runs out. Those are the decisions
 * here, and every figure below is hand-computed so a passing test is
 * evidence about the arithmetic rather than a re-run of it.
 */

const D = (value: string) => new Prisma.Decimal(value);
const utc = (dateOnly: string) => new Date(`${dateOnly}T00:00:00.000Z`);

const NOW = utc('2026-09-01');

/** Money-location ids are real UUIDs here, not `ma-0` labels: the wire
 * contract declares that field a uuid, and a fixture that could not survive
 * its own response schema would let a shape bug reach production looking
 * tested. */
function moneyLocationId(index: number): string {
  return `00000000-0000-7000-8000-${String(index).padStart(12, '0')}`;
}

function stubMoneyAccounts(balances: [string, string][] = []): MoneyAccountService {
  return {
    list: vi.fn().mockResolvedValue(
      balances.map(([name, balance], index) => ({
        id: moneyLocationId(index),
        name,
        type: 'BANK',
        archivedAt: null,
        balance: D(balance),
      })),
    ),
  } as unknown as MoneyAccountService;
}

interface BillStub {
  id?: string;
  vendor?: string;
  number?: string;
  dueDate: string;
  outstanding: string;
  overdue?: boolean;
}

function stubVendorDue(bills: BillStub[] = []): VendorDueService {
  return {
    getVendorDueReport: vi.fn().mockResolvedValue({
      companyTotalDue: D('0.00'),
      overdueTotal: D('0.00'),
      aging: [],
      vendors: bills.map((bill, index) => ({
        vendor: { id: `v-${index}`, name: bill.vendor ?? `Supplier ${index}` },
        totalDue: D(bill.outstanding),
        bills: [
          {
            bill: {
              id: bill.id ?? `b-${index}`,
              billNumber: bill.number ?? `BILL-${index}`,
              dueDate: utc(bill.dueDate),
            },
            outstandingAmount: D(bill.outstanding),
            overdue: bill.overdue ?? false,
          },
        ],
      })),
    }),
  } as unknown as VendorDueService;
}

interface InvoiceStub {
  id?: string;
  client?: string;
  number?: string;
  dueDate: string;
  outstanding: string;
  overdue?: boolean;
}

function stubClientDue(invoices: InvoiceStub[] = []): ClientDueService {
  return {
    getClientDueReport: vi.fn().mockResolvedValue({
      companyTotalDue: D('0.00'),
      overdueTotal: D('0.00'),
      aging: [],
      clients: invoices.map((invoice, index) => ({
        client: { id: `c-${index}`, name: invoice.client ?? `Customer ${index}` },
        totalDue: D(invoice.outstanding),
        invoices: [
          {
            invoice: {
              id: invoice.id ?? `i-${index}`,
              invoiceNumber: invoice.number ?? `INV-${index}`,
              dueDate: utc(invoice.dueDate),
            },
            outstandingAmount: D(invoice.outstanding),
            overdue: invoice.overdue ?? false,
          },
        ],
      })),
    }),
  } as unknown as ClientDueService;
}

interface SubscriptionStub {
  id?: string;
  name?: string;
  amount: string;
  cycle: 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
  nextRenewalDate: string;
}

function stubSubscriptions(subscriptions: SubscriptionStub[] = []): SubscriptionService {
  return {
    listSubscriptions: vi.fn().mockResolvedValue(
      subscriptions.map((subscription, index) => ({
        id: subscription.id ?? `s-${index}`,
        name: subscription.name ?? `Service ${index}`,
        amount: D(subscription.amount),
        cycle: subscription.cycle,
        nextRenewalDate: utc(subscription.nextRenewalDate),
      })),
    ),
  } as unknown as SubscriptionService;
}

interface LoanRowStub {
  periodNumber: number;
  dueDate: string;
  principal: string;
  interest: string;
  status?: 'SCHEDULED' | 'POSTED' | 'SKIPPED';
}

function stubLoans(rows: LoanRowStub[] = [], lender = 'City Bank'): LoanService {
  const loan = { id: 'loan-1', lenderName: lender };
  return {
    listLoans: vi.fn().mockResolvedValue(rows.length > 0 ? [loan] : []),
    getLoan: vi.fn().mockResolvedValue({
      loan,
      schedule: rows.map((row, index) => ({
        id: `ls-${index}`,
        periodNumber: row.periodNumber,
        dueDate: utc(row.dueDate),
        principalPortion: D(row.principal),
        interestPortion: D(row.interest),
        status: row.status ?? 'SCHEDULED',
      })),
    }),
  } as unknown as LoanService;
}

interface Overrides {
  vendorDue?: VendorDueService;
  clientDue?: ClientDueService;
  subscriptions?: SubscriptionService;
  loans?: LoanService;
  moneyAccounts?: MoneyAccountService;
}

/** Everything empty unless a test says otherwise, so each test states only
 * the one condition it is about. */
function build(over: Overrides = {}): PaymentCalendarServiceImpl {
  return new PaymentCalendarServiceImpl(
    over.vendorDue ?? stubVendorDue(),
    over.clientDue ?? stubClientDue(),
    over.subscriptions ?? stubSubscriptions(),
    over.loans ?? stubLoans(),
    over.moneyAccounts ?? stubMoneyAccounts(),
    () => NOW,
  );
}

describe('PaymentCalendarService', () => {
  describe('the window', () => {
    it('defaults to the next 90 days, pinned to UTC days', async () => {
      const calendar = await build().getCalendar();

      expect(calendar.from.toISOString()).toBe('2026-09-01T00:00:00.000Z');
      // 90 days INCLUSIVE of today, ending at the last millisecond — so a
      // bill due "on the 29th" is inside the window whatever time of day
      // its stored timestamp happens to carry.
      expect(calendar.to.toISOString()).toBe('2026-11-29T23:59:59.999Z');
    });

    it('cuts the last week off at the window end rather than running past it', async () => {
      // A calendar whose last row covers days outside the range the header
      // states is a calendar whose totals cannot be checked against it.
      const calendar = await build().getCalendar({
        from: utc('2026-09-01'),
        to: utc('2026-09-10'),
      });

      expect(calendar.weeks).toHaveLength(2);
      expect(calendar.weeks[0]!.startDate.toISOString()).toBe('2026-09-01T00:00:00.000Z');
      expect(calendar.weeks[0]!.endDate.toISOString()).toBe('2026-09-07T23:59:59.999Z');
      expect(calendar.weeks[1]!.startDate.toISOString()).toBe('2026-09-08T00:00:00.000Z');
      expect(calendar.weeks[1]!.endDate.toISOString()).toBe('2026-09-10T23:59:59.999Z');
    });

    it('puts a payment due on a week boundary in the week that contains it', async () => {
      // The off-by-one that would move a due date by a day. Week 0 is the
      // 1st to the 7th, so the 7th is week 0 and the 8th is week 1 — a
      // calendar that got this wrong would tell a founder they had another
      // week to find the money.
      const calendar = await build({
        vendorDue: stubVendorDue([
          { dueDate: '2026-09-07', outstanding: '1000.00' },
          { dueDate: '2026-09-08', outstanding: '2000.00' },
        ]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-14') });

      expect(calendar.weeks[0]!.goingOut.toFixed(2)).toBe('1000.00');
      expect(calendar.weeks[1]!.goingOut.toFixed(2)).toBe('2000.00');
    });
  });

  describe('a projection is never presented as a fact', () => {
    it('never adds money you are owed into the money you have', async () => {
      // The failure this whole module is built around: a founder reads one
      // confident total, promises a payment against it, and the customer
      // pays three weeks late. The two figures are separate fields and the
      // one called "money you have now" contains only balances.
      const calendar = await build({
        moneyAccounts: stubMoneyAccounts([['Main bank', '50000.00']]),
        clientDue: stubClientDue([{ dueDate: '2026-09-10', outstanding: '80000.00' }]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-14') });

      expect(calendar.moneyYouHaveNow.total.toFixed(2)).toBe('50000.00');
      expect(calendar.totalComingInExpected.toFixed(2)).toBe('80000.00');
    });

    it('runs two balances from the same start, and only one of them counts promises', async () => {
      // 50,000 on hand. 30,000 goes out in week 1; 80,000 is invoiced and
      // due in week 1. Hand-computed:
      //   nobody pays:  50,000 - 30,000            = 20,000
      //   everyone pays: 50,000 + 80,000 - 30,000  = 100,000
      // Both start from the same 50,000, so the gap between them is exactly
      // the amount of hope in the optimistic line.
      const calendar = await build({
        moneyAccounts: stubMoneyAccounts([['Main bank', '50000.00']]),
        vendorDue: stubVendorDue([{ dueDate: '2026-09-03', outstanding: '30000.00' }]),
        clientDue: stubClientDue([{ dueDate: '2026-09-05', outstanding: '80000.00' }]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-07') });

      const week = calendar.weeks[0]!;
      expect(week.moneyLeftIfNobodyPaysYou.toFixed(2)).toBe('20000.00');
      expect(week.moneyLeftIfEveryonePays.toFixed(2)).toBe('100000.00');
    });

    it('marks every incoming amount as expected and every bill as recorded', async () => {
      const calendar = await build({
        vendorDue: stubVendorDue([{ dueDate: '2026-09-03', outstanding: '1000.00' }]),
        clientDue: stubClientDue([{ dueDate: '2026-09-04', outstanding: '2000.00' }]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-07') });

      expect(calendar.moneyOut[0]!.basis).toBe('RECORDED');
      expect(calendar.moneyIn[0]!.basis).toBe('EXPECTED');
    });

    it('splits the money-going-out total into what is agreed and what is guessed', async () => {
      // One bill (agreed) and a monthly subscription that renews twice in
      // the window — the first on the date the founder set, the second on a
      // date this service worked out. Hand-computed:
      //   recorded: 1,000 bill + 500 first renewal = 1,500
      //   expected: 500 projected renewal          =   500
      //   total                                    = 2,000
      // A reader must never have to subtract to find out how much of a
      // total was a guess, so all three are published.
      const calendar = await build({
        vendorDue: stubVendorDue([{ dueDate: '2026-09-03', outstanding: '1000.00' }]),
        subscriptions: stubSubscriptions([
          { amount: '500.00', cycle: 'MONTHLY', nextRenewalDate: '2026-09-15' },
        ]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-10-20') });

      expect(calendar.totalGoingOut.toFixed(2)).toBe('2000.00');
      expect(calendar.totalGoingOutRecorded.toFixed(2)).toBe('1500.00');
      expect(calendar.totalGoingOutExpected.toFixed(2)).toBe('500.00');
      expect(calendar.totalGoingOutRecorded.plus(calendar.totalGoingOutExpected).toFixed(2)).toBe(
        calendar.totalGoingOut.toFixed(2),
      );
    });

    it('states what it cannot tell you on every response, including a quiet one', async () => {
      // AC-078's discipline, applied forward. A calendar with nothing in it
      // looks like "you owe nothing", and the sentence that says it only
      // knows what was written down is most needed exactly then.
      const calendar = await build().getCalendar();

      expect(calendar.moneyOut).toEqual([]);
      expect(calendar.limitations.length).toBeGreaterThan(0);
      expect(calendar.limitations.join(' ')).toContain('Only money you have written down');
    });
  });

  describe('the shortfall', () => {
    it('is decided without counting a single promise', async () => {
      // 10,000 on hand, 25,000 going out in week 1, and 40,000 invoiced and
      // due the same week. If receipts counted, this business looks fine.
      // Counting only money that exists it is 15,000 short, and that is the
      // warning that arrives in time to do something about it.
      const calendar = await build({
        moneyAccounts: stubMoneyAccounts([['Main bank', '10000.00']]),
        vendorDue: stubVendorDue([{ dueDate: '2026-09-03', outstanding: '25000.00' }]),
        clientDue: stubClientDue([{ dueDate: '2026-09-04', outstanding: '40000.00' }]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-07') });

      expect(calendar.shortfall).not.toBeNull();
      expect(calendar.shortfall!.shortBy.toFixed(2)).toBe('15000.00');
      expect(calendar.shortfall!.coveredIfEveryonePays).toBe(true);
    });

    it('reports the shortfall as a positive magnitude, never a negative balance', async () => {
      // N-03: the product says "৳ 2,300 short", never "-৳ 2,300". The sign
      // is stripped here so no client has to decide whether to strip it.
      const calendar = await build({
        moneyAccounts: stubMoneyAccounts([['Main bank', '1000.00']]),
        vendorDue: stubVendorDue([{ dueDate: '2026-09-03', outstanding: '3300.00' }]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-07') });

      expect(calendar.shortfall!.shortBy.toFixed(2)).toBe('2300.00');
      expect(calendar.weeks[0]!.moneyLeftIfNobodyPaysYou.toFixed(2)).toBe('-2300.00');
    });

    it('names the FIRST week the money runs out, not the worst one', async () => {
      // 10,000 on hand. Week 1 takes 12,000 (2,000 short); week 2 takes
      // another 50,000 (52,000 short). Being told about week 2 is being
      // told about a problem that has already happened by then — the
      // actionable date is the first one.
      const calendar = await build({
        moneyAccounts: stubMoneyAccounts([['Main bank', '10000.00']]),
        vendorDue: stubVendorDue([
          { dueDate: '2026-09-03', outstanding: '12000.00' },
          { dueDate: '2026-09-10', outstanding: '50000.00' },
        ]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-14') });

      expect(calendar.shortfall!.weekStartDate.toISOString()).toBe('2026-09-01T00:00:00.000Z');
      expect(calendar.shortfall!.shortBy.toFixed(2)).toBe('2000.00');
    });

    it('is null when the money never runs out inside the window', async () => {
      const calendar = await build({
        moneyAccounts: stubMoneyAccounts([['Main bank', '100000.00']]),
        vendorDue: stubVendorDue([{ dueDate: '2026-09-03', outstanding: '1000.00' }]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-07') });

      expect(calendar.shortfall).toBeNull();
    });

    it('does not call it covered when the optimistic line is short too', async () => {
      // `coveredIfEveryonePays: false` is the worst case and the one the
      // copy has to be able to distinguish: the gap does not close even if
      // every customer pays on the day they were asked to.
      const calendar = await build({
        moneyAccounts: stubMoneyAccounts([['Main bank', '1000.00']]),
        vendorDue: stubVendorDue([{ dueDate: '2026-09-03', outstanding: '10000.00' }]),
        clientDue: stubClientDue([{ dueDate: '2026-09-04', outstanding: '2000.00' }]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-07') });

      expect(calendar.shortfall!.coveredIfEveryonePays).toBe(false);
    });
  });

  describe('what is already late', () => {
    it('counts an overdue bill in the first week, not on the date it was due', async () => {
      // An overdue bill dated in the past would fall outside every week and
      // out of the running balance — so the calendar would omit the single
      // payment most likely to cause the shortfall it exists to predict.
      const calendar = await build({
        moneyAccounts: stubMoneyAccounts([['Main bank', '5000.00']]),
        vendorDue: stubVendorDue([
          { dueDate: '2026-07-15', outstanding: '4000.00', overdue: true },
        ]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-07') });

      expect(calendar.weeks[0]!.goingOut.toFixed(2)).toBe('4000.00');
      expect(calendar.weeks[0]!.moneyLeftIfNobodyPaysYou.toFixed(2)).toBe('1000.00');
      // Its real due date is kept on the entry — the calendar moves when it
      // is COUNTED, never what it says happened.
      expect(calendar.moneyOut[0]!.dueDate.toISOString()).toBe('2026-07-15T00:00:00.000Z');
      expect(calendar.moneyOut[0]!.overdue).toBe(true);
    });

    it('publishes what is already late as a subset, so it is never added twice', async () => {
      const calendar = await build({
        vendorDue: stubVendorDue([
          { dueDate: '2026-07-15', outstanding: '4000.00', overdue: true },
          { dueDate: '2026-09-03', outstanding: '1000.00' },
        ]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-07') });

      expect(calendar.totalGoingOut.toFixed(2)).toBe('5000.00');
      expect(calendar.totalAlreadyOverdue.toFixed(2)).toBe('4000.00');
    });

    it('leaves out a bill that has been paid off', async () => {
      const calendar = await build({
        vendorDue: stubVendorDue([{ dueDate: '2026-09-03', outstanding: '0.00' }]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-07') });

      expect(calendar.moneyOut).toEqual([]);
    });
  });

  describe('subscription renewals', () => {
    it('projects forward with the cycle arithmetic Subscriptions already owns', async () => {
      // 31 January + 1 month is 28 February, not 3 March — `addCycle`'s
      // end-of-month clamping. This service calls it rather than doing its
      // own date maths, and this test is what proves the reuse is real.
      const calendar = await build({
        subscriptions: stubSubscriptions([
          { amount: '1200.00', cycle: 'MONTHLY', nextRenewalDate: '2027-01-31' },
        ]),
      }).getCalendar({ from: utc('2027-01-01'), to: utc('2027-03-31') });

      const dates = calendar.moneyOut.map((entry) => entry.dueDate.toISOString().slice(0, 10));
      expect(dates).toEqual(['2027-01-31', '2027-02-28', '2027-03-28']);
    });

    it('calls the founder’s own next date recorded and every date it worked out expected', async () => {
      const calendar = await build({
        subscriptions: stubSubscriptions([
          { amount: '1200.00', cycle: 'MONTHLY', nextRenewalDate: '2026-09-15' },
        ]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-11-30') });

      expect(calendar.moneyOut.map((entry) => entry.basis)).toEqual([
        'RECORDED',
        'EXPECTED',
        'EXPECTED',
      ]);
    });

    it('shows a missed renewal once, not once per cycle since it lapsed', async () => {
      // A subscription six months past its renewal date has not been
      // charged six times that nobody wrote down — inventing five payments
      // would put money in the calendar that no evidence supports.
      const calendar = await build({
        subscriptions: stubSubscriptions([
          { amount: '1200.00', cycle: 'MONTHLY', nextRenewalDate: '2026-03-10' },
        ]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-30') });

      const overdue = calendar.moneyOut.filter((entry) => entry.overdue);
      expect(overdue).toHaveLength(1);
      expect(overdue[0]!.dueDate.toISOString()).toBe('2026-03-10T00:00:00.000Z');
      // And the projection still resumes inside the window: 10 March plus
      // six months is 10 September.
      expect(
        calendar.moneyOut.filter((entry) => !entry.overdue).map((e) => e.dueDate.toISOString()),
      ).toEqual(['2026-09-10T00:00:00.000Z']);
    });

    it('gives each occurrence of one subscription its own id', async () => {
      // Three rows sharing one id would collapse into one in any keyed
      // render, and the calendar would quietly show a third of the money.
      const calendar = await build({
        subscriptions: stubSubscriptions([
          { amount: '1200.00', cycle: 'MONTHLY', nextRenewalDate: '2026-09-15' },
        ]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-11-30') });

      expect(new Set(calendar.moneyOut.map((entry) => entry.id)).size).toBe(3);
    });
  });

  describe('loan repayments', () => {
    it('shows what the agreement requires inside the window', async () => {
      const calendar = await build({
        loans: stubLoans([
          { periodNumber: 4, dueDate: '2026-09-05', principal: '8000.00', interest: '750.00' },
        ]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-07') });

      expect(calendar.moneyOut).toHaveLength(1);
      // Principal and the charge for borrowing, as one payment — because
      // that is what leaves the account on the day.
      expect(calendar.moneyOut[0]!.amount.toFixed(2)).toBe('8750.00');
      expect(calendar.moneyOut[0]!.basis).toBe('RECORDED');
      expect(calendar.moneyOut[0]!.kind).toBe('LOAN_REPAYMENT');
    });

    it('leaves out a repayment date that has already passed', async () => {
      // Deliberately shows LESS than it could. Nothing in the schedule
      // records whether a repayment was made — its status tracks whether
      // the period's interest was recognised, which is a different event —
      // so a past row might be money already sent to the lender. Claiming
      // it is still owed is the one direction of error a payment calendar
      // must never make.
      const calendar = await build({
        loans: stubLoans([
          { periodNumber: 1, dueDate: '2026-08-05', principal: '8000.00', interest: '750.00' },
          { periodNumber: 2, dueDate: '2026-09-05', principal: '8000.00', interest: '700.00' },
        ]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-07') });

      expect(calendar.moneyOut).toHaveLength(1);
      expect(calendar.moneyOut[0]!.dueDate.toISOString()).toBe('2026-09-05T00:00:00.000Z');
      // And the calendar says so out loud rather than leaving the reader to
      // wonder why their loan is missing.
      expect(calendar.limitations.join(' ')).toContain('Repayments on a loan');
    });

    it('skips a scheduled period that requires nothing', async () => {
      const calendar = await build({
        loans: stubLoans([
          { periodNumber: 9, dueDate: '2026-09-05', principal: '0.00', interest: '0.00' },
        ]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-07') });

      expect(calendar.moneyOut).toEqual([]);
    });
  });

  describe('ordering and shape', () => {
    it('returns every obligation in date order regardless of which source it came from', async () => {
      // Three sources read concurrently. A reader scanning a calendar reads
      // it in time order; interleaving is the service's job, not a
      // component's.
      const calendar = await build({
        vendorDue: stubVendorDue([{ dueDate: '2026-09-20', outstanding: '100.00' }]),
        subscriptions: stubSubscriptions([
          { amount: '200.00', cycle: 'YEARLY', nextRenewalDate: '2026-09-05' },
        ]),
        loans: stubLoans([
          { periodNumber: 1, dueDate: '2026-09-12', principal: '300.00', interest: '0.00' },
        ]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-30') });

      expect(calendar.moneyOut.map((entry) => entry.kind)).toEqual([
        'SUBSCRIPTION_RENEWAL',
        'LOAN_REPAYMENT',
        'BILL',
      ]);
    });

    it('gives every entry somewhere to go and something the reader did not already know', async () => {
      // The same rule the needs-attention panel holds: naming a payment
      // without a route to it is a nag, and a second line that restates the
      // first has told the reader nothing.
      const calendar = await build({
        vendorDue: stubVendorDue([{ dueDate: '2026-09-03', outstanding: '100.00' }]),
        clientDue: stubClientDue([{ dueDate: '2026-09-04', outstanding: '200.00' }]),
        subscriptions: stubSubscriptions([
          { amount: '300.00', cycle: 'MONTHLY', nextRenewalDate: '2026-09-05' },
        ]),
        loans: stubLoans([
          { periodNumber: 1, dueDate: '2026-09-06', principal: '400.00', interest: '0.00' },
        ]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-09-07') });

      for (const entry of [...calendar.moneyOut, ...calendar.moneyIn]) {
        expect(entry.href.startsWith('/'), entry.id).toBe(true);
        expect(entry.detail.length, entry.id).toBeGreaterThan(0);
        expect(entry.detail, entry.id).not.toBe(entry.name);
      }
    });

    it('lists money locations beside the total so a reader can check it', async () => {
      const calendar = await build({
        moneyAccounts: stubMoneyAccounts([
          ['Main bank', '40000.00'],
          ['Cash box', '2500.50'],
        ]),
      }).getCalendar();

      expect(calendar.moneyYouHaveNow.total.toFixed(2)).toBe('42500.50');
      expect(calendar.moneyYouHaveNow.locations.map((l) => l.name)).toEqual([
        'Main bank',
        'Cash box',
      ]);
    });
  });

  describe('the vocabulary the API itself ships (V-01)', () => {
    it('never puts a banned accounting word in a string this screen renders', async () => {
      // This is a Simple-mode surface and every one of these strings is
      // rendered verbatim by the page. §13.3 says the leaks are almost
      // always in copy written last and reviewed least, which is exactly
      // what a `detail` line and a limitations sentence are.
      const banned =
        /\b(debits?|credits?|credited|journals?|ledgers?|posted|posting|postings?|accruals?|double[- ]entry|trial balances?)\b/i;

      const calendar = await build({
        vendorDue: stubVendorDue([
          { dueDate: '2026-07-15', outstanding: '100.00', overdue: true },
          { dueDate: '2026-09-03', outstanding: '100.00' },
        ]),
        clientDue: stubClientDue([
          { dueDate: '2026-07-16', outstanding: '200.00', overdue: true },
          { dueDate: '2026-09-04', outstanding: '200.00' },
        ]),
        subscriptions: stubSubscriptions([
          { amount: '300.00', cycle: 'MONTHLY', nextRenewalDate: '2026-03-05' },
        ]),
        loans: stubLoans([
          { periodNumber: 1, dueDate: '2026-09-06', principal: '400.00', interest: '10.00' },
        ]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-11-30') });

      const prose = [
        ...calendar.limitations,
        ...calendar.moneyOut.map((entry) => entry.detail),
        ...calendar.moneyIn.map((entry) => entry.detail),
      ];

      // The fixture deliberately exercises every branch that writes prose —
      // overdue and not, projected and not — so a leak in the branch nobody
      // renders in development is still caught here.
      expect(prose.length).toBeGreaterThan(8);
      for (const sentence of prose) {
        expect(banned.test(sentence), sentence).toBe(false);
      }
    });
  });

  describe('the wire contract', () => {
    it('survives its own response schema, which the serializer ENFORCES', async () => {
      // `routes/shared-schemas.ts` documents this failure at length because
      // it has already happened once in this codebase: the response schema
      // is a wire FILTER, so a field the mapper produces and the schema
      // omits is silently REMOVED from the response. The mapper is correct,
      // the service is correct, nothing throws, and the value disappears
      // between the two. On this endpoint the field that would vanish is
      // `basis` or a running balance — the two things the whole design
      // exists to keep separate.
      //
      // A negative running balance is deliberately in the fixture: the
      // amount pattern is unsigned and the balance pattern is signed, and
      // getting that backwards would strip exactly the figure that says the
      // money ran out.
      const calendar = await build({
        moneyAccounts: stubMoneyAccounts([['Main bank', '1000.00']]),
        vendorDue: stubVendorDue([
          { dueDate: '2026-07-15', outstanding: '4000.00', overdue: true },
          { dueDate: '2026-09-03', outstanding: '1000.00' },
        ]),
        clientDue: stubClientDue([{ dueDate: '2026-09-04', outstanding: '2000.00' }]),
        subscriptions: stubSubscriptions([
          { amount: '300.00', cycle: 'MONTHLY', nextRenewalDate: '2026-09-05' },
        ]),
        loans: stubLoans([
          { periodNumber: 1, dueDate: '2026-09-06', principal: '400.00', interest: '10.00' },
        ]),
      }).getCalendar({ from: utc('2026-09-01'), to: utc('2026-10-31') });

      const dto = toPaymentCalendarDto(calendar);
      const parsed = PaymentCalendarDtoSchema.parse(dto);

      // `parse` returns only what the schema admits, so comparing the two
      // is what proves nothing was dropped on the way through.
      expect(parsed).toEqual(dto);
      expect(parsed.shortfall).not.toBeNull();
      expect(parsed.weeks[0]!.moneyLeftIfNobodyPaysYou.startsWith('-')).toBe(true);
      expect(parsed.moneyOut.every((entry) => entry.basis.length > 0)).toBe(true);
      expect(parsed.moneyIn.every((entry) => entry.basis === 'EXPECTED')).toBe(true);
    });
  });
});

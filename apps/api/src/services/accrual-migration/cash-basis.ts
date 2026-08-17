import { Prisma, type AccountType } from '@prisma/client';
import type { PeriodTotals } from './types.js';

/**
 * THE CASH-BASIS LENS — Document 3 §14.3's second validation gate, and the
 * only part of it that is arithmetic rather than plumbing, so it lives
 * here, pure, with no database in the way (the same reason
 * client-due-service/accrual-posting.ts is a separate pure module).
 *
 * The gate's claim is precise: converting the BASIS of the books must not
 * move a single cash-basis figure, because the old system WAS cash basis
 * and its published monthly revenue and expense are what people already
 * acted on. If a historical month reads differently after the conversion
 * than it did before, the conversion rewrote history — which is a
 * different and much worse thing than changing the basis.
 *
 * ── How a cash-basis figure is derived from accrual books ───────────────
 *
 * Cash-basis revenue for a month = revenue to the extent it was SETTLED BY
 * A RECEIPT in that month. Cash-basis expense = expense to the extent it
 * was settled by a PAYMENT. So the lens does two things:
 *
 *   1. REMOVES every accrual-only recognition — the invoice-issue entries,
 *      the bill-record entries, the credit notes, the settlement entries
 *      (which recognize nothing at all under accrual), and everything the
 *      migration itself posted. What survives is revenue and expense from
 *      the paths that were ALREADY cash-timed and that this conversion
 *      never touched: money deposits, office expenses, depreciation and
 *      the rest.
 *   2. ADDS BACK each receipt's revenue portion and each payment's amount,
 *      at the date the cash actually moved.
 *
 * Step 2's receipt split is deliberately the SAME function the old
 * cash-basis `recordReceipt` used to decide how much of an arriving
 * payment was revenue and how much was VAT collected on the client's
 * behalf (`splitReceiptAmount`). It has to be: the gate is asserting that
 * this lens reproduces the old ledger to the cent, and reproducing it with
 * a second, independently-written split would be asserting that two
 * roundings happen to agree, not that the figure is unchanged.
 *
 * Note what the lens does NOT do: it never looks at whether a receipt's
 * invoice was backfilled. It is a view over the whole book, applied
 * identically before and after, which is the only way its two readings are
 * comparable.
 */

/** The calendar month an entry falls in, as `YYYY-MM`. `entry_date` is a
 * DATE column, so Prisma hands back UTC midnight and a UTC slice is exact
 * — never a local-timezone read, which would move a 1st-of-the-month entry
 * into the previous period west of Greenwich. */
export function periodKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

export function zeroTotals(): PeriodTotals {
  return { revenue: new Prisma.Decimal(0), expense: new Prisma.Decimal(0) };
}

/** One entry, reduced to what the lens cares about. Deliberately structural
 * rather than the Prisma type, so this module stays pure and testable. */
export interface EntryMovement {
  entryDate: Date;
  lines: { accountId: string; debit: Prisma.Decimal; credit: Prisma.Decimal }[];
}

/** Cash that actually moved in one month, already split into its
 * revenue/expense portion by the caller. */
export interface CashMovement {
  period: string;
  amount: Prisma.Decimal;
}

function addTo(
  totals: Map<string, PeriodTotals>,
  period: string,
  revenue: Prisma.Decimal,
  expense: Prisma.Decimal,
): void {
  const current = totals.get(period) ?? zeroTotals();
  totals.set(period, {
    revenue: current.revenue.plus(revenue),
    expense: current.expense.plus(expense),
  });
}

/**
 * Revenue and expense movement of a set of entries, by month, in each
 * family's NATURAL sign: revenue is credit-minus-debit (so a reversal of a
 * revenue entry subtracts), expense is debit-minus-credit. Every other
 * account family contributes nothing — the P&L is these two.
 */
export function movementByPeriod(
  entries: EntryMovement[],
  accountTypeById: ReadonlyMap<string, AccountType>,
): Map<string, PeriodTotals> {
  const totals = new Map<string, PeriodTotals>();

  for (const entry of entries) {
    const period = periodKey(entry.entryDate);
    for (const line of entry.lines) {
      const type = accountTypeById.get(line.accountId);
      if (type === 'REVENUE') {
        addTo(totals, period, line.credit.minus(line.debit), new Prisma.Decimal(0));
      } else if (type === 'EXPENSE') {
        addTo(totals, period, new Prisma.Decimal(0), line.debit.minus(line.credit));
      }
    }
  }

  return totals;
}

/**
 * The lens itself.
 *
 * `ledgerTotals` is every revenue/expense movement in the book, by month.
 * `excluded` is the accrual-only subset to take back out (see this file's
 * header). `receiptRevenue`/`paymentExpense` are the cash-timed figures to
 * add back.
 */
export function applyCashBasisLens(
  ledgerTotals: ReadonlyMap<string, PeriodTotals>,
  excluded: ReadonlyMap<string, PeriodTotals>,
  receiptRevenue: readonly CashMovement[],
  paymentExpense: readonly CashMovement[],
): Map<string, PeriodTotals> {
  const totals = new Map<string, PeriodTotals>();

  for (const [period, figures] of ledgerTotals) {
    addTo(totals, period, figures.revenue, figures.expense);
  }
  for (const [period, figures] of excluded) {
    addTo(totals, period, figures.revenue.negated(), figures.expense.negated());
  }
  for (const movement of receiptRevenue) {
    addTo(totals, movement.period, movement.amount, new Prisma.Decimal(0));
  }
  for (const movement of paymentExpense) {
    addTo(totals, movement.period, new Prisma.Decimal(0), movement.amount);
  }

  return totals;
}

/** Every month named by either side, oldest first — so a period that
 * exists in one reading and not the other is compared (against zero)
 * rather than silently skipped. A gate that only checks the months both
 * sides agree exist would pass a migration that invented a whole new
 * period. */
export function unionOfPeriods(...totals: ReadonlyMap<string, PeriodTotals>[]): string[] {
  const periods = new Set<string>();
  for (const map of totals) {
    for (const period of map.keys()) periods.add(period);
  }
  return [...periods].sort();
}

export function totalsFor(totals: ReadonlyMap<string, PeriodTotals>, period: string): PeriodTotals {
  return totals.get(period) ?? zeroTotals();
}

import { Prisma } from '@prisma/client';
import type { Invoice, Receipt } from '@prisma/client';
import {
  bucketForDate,
  buildAgingBuckets as buildSharedAgingBuckets,
  computeDue,
  computeLineTotal,
} from '../due-tracking/due-calculation.js';
import type { AgingBucket, AgingBucketLabel } from '../due-tracking/types.js';
import type { InvoiceDue } from './types.js';

/**
 * FR-210 — PARTIALLY closed here. Read what is left before citing it.
 *
 * This file used to declare `export const VAT_RATE = new
 * Prisma.Decimal('0.05')` and apply it below, so Bangladesh's 5% was baked
 * into every invoice this system has ever posted. The rate now arrives as
 * an ARGUMENT; the value lives in `src/config/tax-policy.ts`.
 *
 * Be precise about what that settles. **No tax rate lives in this
 * calculation module any more** — that part is genuinely done, and this
 * module now has no opinion whatever about what a rate should be. But the
 * rate moved only ONE LAYER UP: `client-due.service.ts` imports
 * `salesTaxRate()`, so the accounting core still reaches OUT for a rate
 * rather than being HANDED one. FR-210 is not fully satisfied until the
 * M22 tax module supplies the tax AMOUNT to the core as an input
 * (FR-211, FR-213). `src/config/tax-policy.ts` states the exact remaining
 * step; do not read this refactor as having closed the requirement.
 *
 * Nothing about the arithmetic changed. A 5% rate supplied from the edge
 * produces byte-identical postings to the 5% that used to be spelled here.
 * `test/services/client-due-service/tax-rate-boundary.test.ts` proves that
 * directly: it reimplements the OLD baked-in rule and requires the posted
 * journal lines to match it, line for line, on every rounding corner.
 *
 * Taking the rate per call (rather than per process) is also what unblocks
 * per-line tax, FR-71: two lines on one invoice can now be charged at two
 * rates without this module learning anything about either.
 */

/**
 * ── BR-10 CHANGED MEANING (FR-70, 2026-08-17). READ THIS. ──────────────
 *
 * BR-10 used to be "an invoice is due 15 days after it is issued", full
 * stop, and this constant WAS that rule. It is not any more.
 *
 * BR-10 is now "an invoice is due after the party's agreed payment terms",
 * and the terms live on the party — `clients.payment_term_days`,
 * `vendors.payment_term_days` (migration 20260817160000). This constant is
 * no longer a rule at all: it is the FALLBACK for a caller that has no
 * party to ask, and its value is 15 only because that is the column's
 * default, which is in turn 15 so that new invoices go on behaving exactly
 * as existing ones do.
 *
 * The renaming is deliberate and is the point. `INVOICE_TERM_DAYS` read as
 * "the term for an invoice"; a constant by that name sitting next to a
 * per-party column is how someone concludes the column is advisory. If you
 * are reaching for this value while holding a client or a vendor, you want
 * THEIR `paymentTermDays`, not this.
 */
export const DEFAULT_INVOICE_TERM_DAYS = 15;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * The due date for a document issued on `issueDate` under `termDays`.
 *
 * `termDays` is required rather than defaulted, so that every call site has
 * to say where its terms came from. A default here would let a caller that
 * simply forgot to load the party silently produce Net 15 invoices for a
 * customer on Net 30, and the resulting invoice is indistinguishable from a
 * correct one — it is a plausible date, on a real invoice, sent to a real
 * customer.
 *
 * A term of 0 is legitimate ("due on receipt") and yields the issue date.
 * The arithmetic is unchanged from the fixed-15 version, deliberately: the
 * same `getTime()` addition, so an invoice at 15 days produces the exact
 * date it always did.
 */
export function computeDueDate(issueDate: Date, termDays: number): Date {
  return new Date(issueDate.getTime() + termDays * MS_PER_DAY);
}

export function computeSubtotal(lines: { amount: string | number }[]): Prisma.Decimal {
  return computeLineTotal(lines);
}

/**
 * Tax on an amount, at a rate the CALLER supplies (FR-210). Rounded to 2dp,
 * the same discipline every money split in this codebase follows.
 *
 * Jurisdiction-neutral by construction: it has no opinion about what the
 * rate should be, only about the arithmetic. Named `Tax`, not `Vat`,
 * because VAT is one jurisdiction's name for one such tax.
 */
export function computeTaxAmount(subtotal: Prisma.Decimal, rate: Prisma.Decimal): Prisma.Decimal {
  return subtotal.times(rate).toDecimalPlaces(2);
}

/**
 * The invoice-shaped wrapper: zero when exempt, otherwise `subtotal x rate`
 * (a founder-supplied exemption reason is validated at the service layer,
 * not here — this is pure arithmetic only).
 *
 * `rate` is REQUIRED, with no default, and that is the whole point of
 * FR-210. A default would let this module go on deciding a jurisdiction's
 * tax rate while merely looking as though it did not, and the one call site
 * would keep compiling if the edge ever stopped supplying one. Required
 * means the compiler enforces the boundary.
 */
export function computeVatAmount(
  subtotal: Prisma.Decimal,
  vatExempt: boolean,
  rate: Prisma.Decimal,
): Prisma.Decimal {
  if (vatExempt) return new Prisma.Decimal(0);
  return computeTaxAmount(subtotal, rate);
}

/** The Client-shaped wrapper around the shared, domain-agnostic
 * computeDue — VAT is added into totalAmount here (Vendor Due has no
 * VAT at all, so this addition step is exactly what stays Client-only;
 * everything past that point is the shared calculation). */
export function computeInvoiceDue(invoice: Invoice, receipts: Receipt[], asOf: Date): InvoiceDue {
  const totalAmount = invoice.subtotal.plus(invoice.vatAmount);
  const totalReceived = receipts.reduce(
    (sum, receipt) => sum.plus(receipt.amount),
    new Prisma.Decimal(0),
  );
  const due = computeDue(totalAmount, totalReceived, invoice.dueDate, asOf);

  // Payment % (founder decision 2026-08-09) -- a plain display figure, not
  // stored anywhere. totalAmount is always > 0 (every invoice line is
  // validated > 0 at creation), so no zero-division guard is needed; the
  // overpayment guard in recordReceipt means totalReceived can never
  // exceed totalAmount, so this never needs clamping either.
  const paymentPercentage = due.totalAmount.isZero()
    ? 0
    : due.totalPaid.dividedBy(due.totalAmount).times(100).toDecimalPlaces(1).toNumber();

  return {
    invoice,
    totalAmount: due.totalAmount,
    totalReceived: due.totalPaid,
    outstandingAmount: due.outstandingAmount,
    status: due.status,
    overdue: due.overdue,
    paymentPercentage,
  };
}

/** Splits one receipt's gross amount into its revenue and VAT portions,
 * proportional to the invoice's own subtotal/VAT ratio -- the same
 * "scale by a factor, round to 2dp" discipline
 * services/reconciliation-service/correction.ts already established for
 * proportional money splits in this codebase. A VAT-exempt invoice (or
 * one with a zero VAT amount) always returns a zero VAT portion. Vendor
 * Due has no equivalent — bills carry no VAT (founder decision
 * 2026-07-23) — so this stays Client-only, unlike the due/aging math
 * below it. */
export function splitReceiptAmount(
  receiptAmount: Prisma.Decimal,
  invoice: Invoice,
): { revenuePortion: Prisma.Decimal; vatPortion: Prisma.Decimal } {
  if (invoice.vatAmount.isZero()) {
    return { revenuePortion: receiptAmount, vatPortion: new Prisma.Decimal(0) };
  }
  const totalAmount = invoice.subtotal.plus(invoice.vatAmount);
  const vatPortion = receiptAmount
    .times(invoice.vatAmount)
    .dividedBy(totalAmount)
    .toDecimalPlaces(2);
  const revenuePortion = receiptAmount.minus(vatPortion);
  return { revenuePortion, vatPortion };
}

export function bucketForInvoice(due: InvoiceDue, asOf: Date): AgingBucketLabel {
  return bucketForDate(due.invoice.dueDate, asOf);
}

export function buildAgingBuckets(dues: InvoiceDue[], asOf: Date): AgingBucket[] {
  return buildSharedAgingBuckets(
    dues.map((due) => ({ outstandingAmount: due.outstandingAmount, dueDate: due.invoice.dueDate })),
    asOf,
  );
}

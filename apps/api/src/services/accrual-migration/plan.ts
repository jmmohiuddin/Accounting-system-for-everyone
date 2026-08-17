import { Prisma } from '@prisma/client';
import type { RevenueLineSource } from '../client-due-service/accrual-posting.js';

/**
 * The one piece of judgement the backfill has to exercise, isolated here
 * and pure so it can be asserted against a hand-computed expectation with
 * no database in the way (the same reason accrual-posting.ts is separate
 * from the services that call it).
 *
 * Everything else the migration does is mechanical: it re-uses
 * `buildInvoiceIssueLines`, `buildBillRecordLines`,
 * `buildReceiptSettlementLines` and `buildPaymentSettlementLines`
 * unchanged, because a migration that posted an invoice differently from
 * how the live system posts one would produce a book that could never be
 * reconciled against the code that maintains it.
 */

/**
 * WHICH REVENUE ACCOUNTS AN OLD INVOICE'S ISSUE ENTRY CREDITS, and for how
 * much each.
 *
 * `Invoice.subtotal` is authoritative for the TOTAL, not the sum of the
 * lines — and that is not a stylistic preference. The application-side due
 * calculation (settlement.ts) computes an invoice's total as
 * `subtotal + vatAmount` and never re-sums the lines, so Gate 3 compares
 * the Accounts Receivable balance against a figure derived from
 * `subtotal`. An issue entry debiting anything else would fail that gate,
 * correctly.
 *
 * The lines are therefore used only to SPLIT that total across revenue
 * categories, and only when they reconcile to it exactly. Where they do
 * not — a pre-Phase-3.4 invoice with no line rows at all, or historical
 * data whose lines drifted from the stored subtotal — the whole subtotal
 * credits the invoice's own `revenueAccountId`, which was the V1 shape and
 * is always present. A migration is not the place to discover and silently
 * "fix" a subledger inconsistency; it posts what the subledger says the
 * invoice is worth and leaves the discrepancy visible.
 *
 * Lines sharing an account are NOT merged here — `buildInvoiceIssueLines`
 * already does that, in first-appearance order.
 */
export function buildInvoiceRevenueSources(
  invoice: { subtotal: Prisma.Decimal; revenueAccountId: string },
  lines: readonly { amount: Prisma.Decimal; revenueAccountId: string | null }[],
): RevenueLineSource[] {
  const lineTotal = lines.reduce((sum, line) => sum.plus(line.amount), new Prisma.Decimal(0));

  if (lines.length === 0 || !lineTotal.equals(invoice.subtotal)) {
    return [{ amount: invoice.subtotal, revenueAccountId: invoice.revenueAccountId }];
  }

  return lines.map((line) => ({
    amount: line.amount,
    revenueAccountId: line.revenueAccountId ?? invoice.revenueAccountId,
  }));
}

/** True when the lines reconcile to the stored subtotal, i.e. when the
 * per-line revenue split above was actually usable. Reported so a run over
 * a book with drifted line data says so out loud rather than quietly
 * collapsing to one category. */
export function linesReconcileToSubtotal(
  invoice: { subtotal: Prisma.Decimal },
  lines: readonly { amount: Prisma.Decimal }[],
): boolean {
  if (lines.length === 0) return false;
  return lines
    .reduce((sum, line) => sum.plus(line.amount), new Prisma.Decimal(0))
    .equals(invoice.subtotal);
}

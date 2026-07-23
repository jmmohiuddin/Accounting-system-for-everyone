import type { Prisma } from '@prisma/client';

/**
 * Genuinely shared infrastructure between Client Due (§14.1) and Vendor
 * Due (§14.2), per founder decision 2026-07-23: "Extract only the
 * genuinely shared infrastructure: Due calculation, Aging calculation,
 * Status badge, Dashboard widget. Keep repositories, CRUD services and
 * UnitOfWork separate." This module knows nothing about Invoices,
 * Bills, Receipts, or Payments — only the domain-agnostic shape every
 * due-tracking entity reduces to: an amount owed, an amount paid, and a
 * due date.
 */

export type DueStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';

export type AgingBucketLabel = 'CURRENT' | '1-30' | '31-60' | '61-90' | '90+';

export interface AgingBucket {
  label: AgingBucketLabel;
  amount: Prisma.Decimal;
}

/** The minimum shape `buildAgingBuckets` needs from any due-tracking
 * item (an Invoice's or a Bill's own computed due state) — deliberately
 * not the full `InvoiceDue`/`BillDue` shape, so this module never
 * depends on either domain's own types. */
export interface AgingEntry {
  outstandingAmount: Prisma.Decimal;
  dueDate: Date;
}

export interface DueComputation {
  totalAmount: Prisma.Decimal;
  totalPaid: Prisma.Decimal;
  outstandingAmount: Prisma.Decimal;
  status: DueStatus;
  /** True only when outstandingAmount > 0 AND past dueDate. */
  overdue: boolean;
}

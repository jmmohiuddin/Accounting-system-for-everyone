import type { Prisma } from '@prisma/client';

/**
 * THE HISTORICAL BACKFILL's own vocabulary (Document 3 §14.3).
 *
 * Kept in its own file, like every other service in this codebase, so the
 * CLI can render a report without importing the machinery that produced
 * it — and so the three validation gates can be described as data
 * (`GateResult`) rather than as console output, which is what lets the
 * scenario test assert on them.
 */

export type GateStatus = 'PASS' | 'FAIL';

/**
 * One of Document 3 §14.3's three gates. `figures` is what the gate
 * MEASURED (printed whether it passed or failed — a gate that only speaks
 * up when it fails cannot be reviewed), `failures` is what it objected to.
 */
export interface GateResult {
  id: 'trial-balance' | 'cash-basis-periods' | 'ar-ap-agreement';
  name: string;
  status: GateStatus;
  figures: string[];
  failures: string[];
}

/**
 * Every row the scan classified. The "already" counts are the idempotency
 * evidence: a second run reports the entire book in those buckets and
 * converts nothing.
 */
export interface BackfillCounts {
  invoicesScanned: number;
  invoicesConverted: number;
  invoicesAlreadyPosted: number;

  billsScanned: number;
  billsConverted: number;
  billsAlreadyPosted: number;

  receiptsScanned: number;
  receiptsConverted: number;
  /** Already settling Accounts Receivable — recorded after the conversion,
   * so there is nothing about them to convert. */
  receiptsAlreadyAccrual: number;
  /** Old-shape, but their entry has already been reversed by something
   * else (a reconciliation correction). Left alone deliberately — see
   * accrual-migration.service.ts. */
  receiptsSkippedAlreadyReversed: number;

  paymentsScanned: number;
  paymentsConverted: number;
  paymentsAlreadyAccrual: number;
  paymentsSkippedAlreadyReversed: number;

  /** Journal entries this run posted (or, in dry-run, would have). */
  entriesPosted: number;
}

export type PostingKind =
  | 'INVOICE_ISSUE'
  | 'BILL_RECORD'
  | 'RECEIPT_REPLACEMENT'
  | 'RECEIPT_REVERSAL'
  | 'PAYMENT_REVERSAL'
  | 'PAYMENT_REPLACEMENT';

/** One posted entry, flattened for the report. `referenceNumber` is the
 * one Trigger 6 actually assigned — in dry-run it is a real reference
 * number from a real insert that was then rolled back, not a guess. */
export interface PostingSummary {
  kind: PostingKind;
  /** Invoice/bill number, or the settled document's number for a pair. */
  subject: string;
  /** YYYY-MM-DD — always the ORIGINAL document's date, never today's. */
  entryDate: string;
  referenceNumber: string;
  amount: string;
}

export interface BackfillReport {
  /** The shared `sourceId` on every entry this run posted (Document 3
   * §14.3: "identifiable, auditable and reversible as a unit"). */
  batchId: string;
  /** False for a dry run — the postings below were simulated and rolled
   * back. */
  committed: boolean;
  counts: BackfillCounts;
  postings: PostingSummary[];
  gates: GateResult[];
  /** FAIL if ANY gate failed; in that case nothing was committed. */
  status: GateStatus;
}

/** Revenue and expense recognized in one calendar month, in their natural
 * (credit-normal / debit-normal) sign. */
export interface PeriodTotals {
  revenue: Prisma.Decimal;
  expense: Prisma.Decimal;
}

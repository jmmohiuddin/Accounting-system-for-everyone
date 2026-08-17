import type { AgingBucketDto, ClientDto, VendorDto } from '@nfos/shared';
import { request } from '../http.js';

/**
 * Statements of account — FR-76 (customer) and FR-84 (supplier).
 *
 * A statement of account is not a financial statement. It is one party's
 * sub-ledger written out in the order things happened: what you were
 * charged, what you paid, and what is left after each event. It answers
 * "why do I owe you this?", which is the question a customer actually
 * disputes, and it is the document that gets emailed when they do.
 *
 * ── These endpoints do not exist on the API yet ─────────────────────────
 *
 * Nothing on the API produces one today. The nearest thing,
 * `GET /clients/:id/activity`, is a live-derived human-readable feed with
 * no figures on it at all, and `GET /client-due` gives a snapshot with no
 * period and no ordering.
 *
 * ── Why `balance` is on the wire and not computed here (A6) ─────────────
 *
 * The running balance is the whole point of a statement, and it is the
 * figure a reader will act on. It is arithmetic over money, so it is the
 * server's: the client renders `line.balance`, it never adds
 * `previous + charge - payment`. The same goes for `openingBalance`,
 * `closingBalance` and the two totals — every one of them arrives finished.
 *
 * Not yet exported from `src/api/index.ts` — serialised through the team
 * lead; the line to add is in this task's report.
 */

/**
 * What kind of event a statement line is. `OPENING` is the balance brought
 * forward at the start of the period and is rendered as a line rather than
 * as a separate header, because a reader following a running balance down
 * a column needs the number it started from to be in that column.
 */
export type StatementLineKind =
  'OPENING' | 'INVOICE' | 'RECEIPT' | 'CREDIT_NOTE' | 'BILL' | 'PAYMENT';

export interface PartyStatementLineDto {
  date: string;
  kind: StatementLineKind;
  /** The document's own number — `INV-2026-000001`, `BILL-2026-000004`. */
  reference: string;
  /** Plain language, already in the reader's vocabulary. */
  description: string;
  /** Increases what is owed. Exactly one of `charge`/`payment` is set on
   * any line except `OPENING`, where both are null. */
  charge: string | null;
  /** Reduces what is owed — a receipt, a payment, a credit note. */
  payment: string | null;
  /** What is owed AFTER this line. Server-computed (A6). */
  balance: string;
  /** D3/T-07 drill-through. Null where the line has no document behind it. */
  invoiceId: string | null;
  billId: string | null;
  journalEntryId: string | null;
}

interface PartyStatementBaseDto {
  from: string;
  to: string;
  openingBalance: string;
  closingBalance: string;
  totalCharges: string;
  totalPayments: string;
  lines: PartyStatementLineDto[];
  /** Aging of the closing balance, as at `to` — the "how late is what is
   * left" half of the same question the statement answers chronologically. */
  aging: AgingBucketDto[];
  /** P-03. */
  generatedAt: string;
}

export interface CustomerStatementDto extends PartyStatementBaseDto {
  client: ClientDto;
}

export interface VendorStatementDto extends PartyStatementBaseDto {
  vendor: VendorDto;
}

export interface StatementPeriodParams {
  /** YYYY-MM-DD, inclusive. */
  from: string;
  /** YYYY-MM-DD, inclusive. */
  to: string;
}

/** FR-76. */
export function getCustomerStatement(
  clientId: string,
  period: StatementPeriodParams,
): Promise<CustomerStatementDto> {
  return request<CustomerStatementDto>(`/clients/${clientId}/statement`, { query: { ...period } });
}

/** FR-84. */
export function getVendorStatement(
  vendorId: string,
  period: StatementPeriodParams,
): Promise<VendorStatementDto> {
  return request<VendorStatementDto>(`/vendors/${vendorId}/statement`, { query: { ...period } });
}

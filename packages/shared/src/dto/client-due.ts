import type { IsoDateString, MoneyString } from '../common.js';
import type { AgingBucketDto, DueStatus } from './due-tracking.js';

/** Client Due (Architecture §14.1, founder decisions 2026-07-23). V1
 * minimal scope: Clients, Invoices, Invoice Lines, Receipts only — no
 * Engagements/Projects/Milestones/Rate Card Versions. Every due/aging/
 * overdue field below is computed live on every read, never stored
 * (DU-02). */

export interface ClientDto {
  id: string;
  name: string;
  contactInfo: string | null;
  companyName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  logoUrl: string | null;
  notes: string | null;
  /** FR-70. Days from the invoice's issue date — BR-10 derives the due
   * date from this rather than from a fixed 15. */
  paymentTermDays: number;
  /** FR-70. `null` means NO LIMIT AGREED — not a limit of zero, which is
   * "cash only". A 2dp string when set (Architecture §31). */
  creditLimit: MoneyString | null;
  archivedAt: IsoDateString | null;
  createdAt: IsoDateString;
}

export interface InvoiceLineDto {
  id: string;
  description: string;
  /** Optional itemized qty/unit price (founder decision 2026-08-09) —
   * either both present or both absent. */
  quantity: string | null;
  unitPrice: MoneyString | null;
  amount: MoneyString;
}

export interface ReceiptDto {
  id: string;
  invoiceId: string;
  amount: MoneyString;
  moneyAccountId: string;
  receivedDate: IsoDateString;
  method: string | null;
  note: string | null;
  journalEntryId: string;
  createdByFounderId: string;
  createdAt: IsoDateString;
}

/** Client Due and Vendor Due share the exact same three values (see
 * ./due-tracking.js) — kept as a distinctly-named alias here so
 * existing imports of `InvoiceDueStatus` from this file keep working. */
export type InvoiceDueStatus = DueStatus;

export interface InvoiceDto {
  id: string;
  clientId: string;
  /** Mandatory for every invoice created since 2026-08-09 — nullable only
   * for backward compatibility with invoices predating the Deal entity. */
  dealId: string | null;
  invoiceNumber: string;
  issueDate: IsoDateString;
  dueDate: IsoDateString;
  revenueAccountId: string;
  subtotal: MoneyString;
  vatExempt: boolean;
  vatExemptReason: string | null;
  vatAmount: MoneyString;
  createdByFounderId: string;
  archivedAt: IsoDateString | null;
  createdAt: IsoDateString;

  /** Live-computed (never stored) — subtotal + vatAmount. */
  totalAmount: MoneyString;
  /** Live-computed — sum of every receipt against this invoice. */
  totalReceived: MoneyString;
  /** Live-computed — totalAmount − totalReceived. */
  outstandingAmount: MoneyString;
  status: InvoiceDueStatus;
  /** True only when outstandingAmount > 0 and past dueDate (DU-03). */
  overdue: boolean;
  /** totalReceived / totalAmount * 100, rounded to 1dp (founder decision
   * 2026-08-09) — a plain display figure, never stored. */
  paymentPercentage: number;
}

/**
 * Something that happened alongside a write that SUCCEEDED (FR-70).
 *
 * Never an error — the record exists and there is nothing to retry.
 */
export interface PostingWarningDto {
  code: 'CREDIT_LIMIT_EXCEEDED';
  /** Plain language, ready to render as-is. */
  message: string;
  details: Record<string, string>;
}

/**
 * The 201 body from creating an invoice: the invoice, AND anything worth
 * saying about it.
 *
 * An envelope rather than the invoice itself, so the payload cannot be
 * reached without stepping over `warnings` — a caller that expects the
 * invoice at the top level gets `undefined` at its first field access
 * rather than silently dropping a warning. No 2xx response can be made
 * impossible to ignore (2xx means success, and this succeeded); this is the
 * strongest property available.
 *
 * `warnings` is ALWAYS present, `[]` when empty.
 */
export interface CreateInvoiceResultDto {
  invoice: InvoiceWithDetailsDto;
  warnings: PostingWarningDto[];
}

export interface InvoiceWithDetailsDto extends InvoiceDto {
  lines: InvoiceLineDto[];
  receipts: ReceiptDto[];
}

export interface ClientDueDto {
  client: ClientDto;
  /** Sum of every outstanding (not fully paid) invoice's
   * outstandingAmount for this client. */
  totalDue: MoneyString;
  invoices: InvoiceDto[];
}

export interface ClientDueReportDto {
  companyTotalDue: MoneyString;
  overdueTotal: MoneyString;
  aging: AgingBucketDto[];
  clients: ClientDueDto[];
}

export interface CreateClientInputDto {
  name: string;
  contactInfo?: string;
  companyName?: string;
  phone?: string;
  email?: string;
  address?: string;
  logoUrl?: string;
  notes?: string;
}

export interface UpdateClientInputDto {
  name?: string;
  contactInfo?: string;
  companyName?: string;
  phone?: string;
  email?: string;
  address?: string;
  logoUrl?: string;
  notes?: string;
}

export interface CreateInvoiceLineInputDto {
  description: string;
  /** Either both present or both absent (founder decision 2026-08-09). */
  quantity?: string;
  unitPrice?: string;
  amount: string;
}

export interface CreateInvoiceInputDto {
  clientId: string;
  /** Mandatory — founder decision 2026-08-09: an Invoice belongs to
   * exactly one Deal. */
  dealId: string;
  revenueAccountCode: string;
  /** YYYY-MM-DD; defaults to today. dueDate is always issueDate + 15 days
   * (BR-10) and is never founder-supplied. */
  issueDate?: string;
  vatExempt: boolean;
  /** Mandatory when vatExempt is true (BR-15). */
  vatExemptReason?: string;
  lines: CreateInvoiceLineInputDto[];
}

export interface RecordReceiptInputDto {
  amount: string;
  moneyAccountId: string;
  /** YYYY-MM-DD; defaults to today. */
  receivedDate?: string;
  method?: string;
  note?: string;
}

/** Live-derived Client History (founder decision 2026-08-09) — never
 * stored, never a second Timeline; see apps/api's ClientActivityItem
 * comment for the full reasoning. */
export type ClientActivityTypeDto =
  | 'DEAL_CREATED'
  | 'DEAL_COMPLETED'
  | 'INVOICE_CREATED'
  | 'PAYMENT_RECEIVED'
  | 'INVOICE_PAID'
  | 'NOTE_UPDATED';

export interface ClientActivityItemDto {
  type: ClientActivityTypeDto;
  occurredAt: IsoDateString;
  summary: string;
  dealId?: string;
  invoiceId?: string;
  receiptId?: string;
}

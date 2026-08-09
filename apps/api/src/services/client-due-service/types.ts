import type { Client, Invoice, InvoiceLine, Prisma, Receipt } from '@prisma/client';
import type { AgingBucket, DueStatus } from '../due-tracking/types.js';

export interface CreateClientInput {
  name: string;
  contactInfo?: string;
  companyName?: string;
  phone?: string;
  email?: string;
  address?: string;
  logoUrl?: string;
  notes?: string;
}

export interface UpdateClientInput {
  name?: string;
  contactInfo?: string;
  companyName?: string;
  phone?: string;
  email?: string;
  address?: string;
  logoUrl?: string;
  notes?: string;
}

export interface CreateInvoiceLineInput {
  description: string;
  /** Optional itemized qty/unit price (founder decision 2026-08-09) —
   * either both present or both absent; when present, amount must equal
   * quantity * unitPrice (service-layer enforced). */
  quantity?: string;
  unitPrice?: string;
  amount: string;
}

export interface CreateInvoiceInput {
  clientId: string;
  /** Mandatory — founder decision 2026-08-09: "One Client -> Many Deals ->
   * Many Invoices... Invoice belongs to exactly one Deal." Must name a
   * Deal belonging to the same clientId. */
  dealId: string;
  revenueAccountCode: string;
  createdByFounderId: string;
  /** Defaults to today. dueDate is always issueDate + 15 days (BR-10) —
   * never a separate founder-supplied field. */
  issueDate?: Date;
  vatExempt: boolean;
  /** Mandatory when vatExempt is true (BR-15) — service-layer enforced. */
  vatExemptReason?: string;
  lines: CreateInvoiceLineInput[];
}

export interface RecordReceiptInput {
  invoiceId: string;
  amount: string;
  moneyAccountId: string;
  createdByFounderId: string;
  /** Defaults to today. */
  receivedDate?: Date;
  /** Both added by founder decision 2026-08-09 — no separate installment
   * model. */
  method?: string;
  note?: string;
}

/** Live-computed, never stored (same DU-02 discipline as InvoiceDue itself
 * — see schema.prisma's Client.notesUpdatedAt / Deal.completedAt comments
 * for why no second event-log table exists). Sourced purely from
 * Deal/Invoice/Receipt/Client timestamps already in the database — the
 * global Timeline (Architecture TL-01) is untouched and this is not a
 * second data store, just a different read over the same rows. */
export type ClientActivityType =
  | 'DEAL_CREATED'
  | 'DEAL_COMPLETED'
  | 'INVOICE_CREATED'
  | 'PAYMENT_RECEIVED'
  | 'INVOICE_PAID'
  | 'NOTE_UPDATED';

export interface ClientActivityItem {
  type: ClientActivityType;
  occurredAt: Date;
  summary: string;
  dealId?: string;
  invoiceId?: string;
  receiptId?: string;
}

/** The shared due-tracking module (services/due-tracking/) owns the
 * DueStatus/AgingBucketLabel/AgingBucket definitions — Client Due and
 * Vendor Due both use the exact same three values and bucket labels
 * (founder decision 2026-07-23: due/aging calculation is genuinely
 * shared infrastructure). */
export type InvoiceDueStatus = DueStatus;

export interface InvoiceDue {
  invoice: Invoice;
  totalAmount: Prisma.Decimal;
  totalReceived: Prisma.Decimal;
  outstandingAmount: Prisma.Decimal;
  status: InvoiceDueStatus;
  /** True only when outstandingAmount > 0 AND past dueDate (DU-03). */
  overdue: boolean;
  /** totalReceived / totalAmount * 100, rounded to 1dp (founder decision
   * 2026-08-09) — a plain display figure, never stored. */
  paymentPercentage: number;
}

export interface InvoiceWithDue extends InvoiceDue {
  lines: InvoiceLine[];
  receipts: Receipt[];
}

export interface ClientDue {
  client: Client;
  totalDue: Prisma.Decimal;
  invoices: InvoiceDue[];
}

export interface ClientDueReport {
  companyTotalDue: Prisma.Decimal;
  overdueTotal: Prisma.Decimal;
  aging: AgingBucket[];
  clients: ClientDue[];
}

export interface InvoiceListFilter {
  clientId?: string;
  includeArchived?: boolean;
}

/**
 * Client Due (Architecture §14.1). No engagements/projects/milestones/
 * rate cards, RV-06 payment-behavior scoring, RV-07 revenue concentration,
 * or RV-04 retainer auto-drafting -- all explicitly deferred (founder
 * decision 2026-07-23). Every due/aging/overdue figure is computed live
 * on every call, never stored (DU-02) -- see due-calculation.ts.
 */
export interface ClientDueService {
  createClient(input: CreateClientInput): Promise<Client>;
  listClients(includeArchived?: boolean): Promise<Client[]>;
  /** Throws NotFoundError when no such Client exists — matches every
   * other single-resource getter in this codebase (never a nullable
   * return the route has to re-check). */
  getClient(id: string): Promise<Client>;
  updateClient(id: string, input: UpdateClientInput): Promise<Client>;
  archiveClient(id: string): Promise<void>;
  /** Case-insensitive match against id/name/companyName/phone/email
   * (founder decision 2026-08-09) — not a general search endpoint. */
  searchClients(query: string): Promise<Client[]>;
  /** Live-derived Client History (founder decision 2026-08-09) — see
   * ClientActivityItem's own comment for why this is never a second data
   * store. */
  getClientActivity(clientId: string): Promise<ClientActivityItem[]>;

  createInvoice(input: CreateInvoiceInput): Promise<InvoiceWithDue>;
  listInvoices(filter?: InvoiceListFilter): Promise<InvoiceDue[]>;
  /** Throws NotFoundError when no such Invoice exists. */
  getInvoice(id: string): Promise<InvoiceWithDue>;
  archiveInvoice(id: string): Promise<void>;

  /** Atomic: creates the receipt AND posts its journal entry in one
   * database transaction (founder decision 2026-07-23). */
  recordReceipt(input: RecordReceiptInput): Promise<Receipt>;

  getClientDueReport(): Promise<ClientDueReport>;
}

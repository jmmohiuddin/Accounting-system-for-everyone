import type {
  Client,
  CreditNote,
  CreditNoteKind,
  Invoice,
  InvoiceLine,
  Prisma,
  Receipt,
} from '@prisma/client';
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
  /** FR-70. Omitted takes the column default (15). */
  paymentTermDays?: number;
  /** FR-70. A 2dp decimal string, or `null` for NO LIMIT AGREED. */
  creditLimit?: string | null;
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
  paymentTermDays?: number;
  /** `null` clears an agreed limit; omitting the field leaves it alone.
   * Those are different instructions and stay different all the way down. */
  creditLimit?: string | null;
}

export interface CreateInvoiceLineInput {
  description: string;
  /** Optional itemized qty/unit price (founder decision 2026-08-09) —
   * either both present or both absent; when present, amount must equal
   * quantity * unitPrice (service-layer enforced). */
  quantity?: string;
  unitPrice?: string;
  amount: string;
  /** Per-line revenue category (Phase 3.4). Omitted means "use the
   * invoice's own `revenueAccountCode`" — one revenue account per invoice
   * was the V1 shape and stays the default. Setting it on some lines is
   * what lets a single invoice's issuing entry credit several revenue
   * categories, each for its own share of the subtotal. */
  revenueAccountCode?: string;
}

export interface CreateInvoiceInput {
  clientId: string;
  /** Mandatory — founder decision 2026-08-09: "One Client -> Many Deals ->
   * Many Invoices... Invoice belongs to exactly one Deal." Must name a
   * Deal belonging to the same clientId. */
  dealId: string;
  revenueAccountCode: string;
  createdByFounderId: string;
  /** Defaults to today. `dueDate` is derived, never a separate
   * founder-supplied field — but BR-10 CHANGED MEANING with FR-70
   * (2026-08-17): it is now issueDate + the CLIENT's `paymentTermDays`,
   * not a fixed 15. A client nobody has configured carries the column's
   * default of 15, so the derived date is unchanged for them. See
   * `due-calculation.ts`'s `computeDueDate`. */
  issueDate?: Date;
  /** The founder's exemption DECLARATION, recorded because BR-15 requires
   * the reason to be on record. No longer an input to any calculation here:
   * an exempt supply arrives with `taxAmount: '0.00'`, decided by the tax
   * module, and this service never branches on the flag to compute. */
  vatExempt: boolean;
  /** Mandatory when vatExempt is true (BR-15) — service-layer enforced. */
  vatExemptReason?: string;
  /**
   * FR-213 — THE TAX AMOUNT, COMPUTED BY THE TAX MODULE AND HANDED IN.
   *
   * This field is the whole of FR-210's closure. The accounting core knows
   * no rate, no jurisdiction and no exemption rule; it is told what the tax
   * is, and it stores and posts that figure. `services/tax-service/**`
   * computes it and `routes/client-due.ts` is where the two meet —
   * deliberately at the edge, so swapping jurisdictions changes an adapter
   * and no accounting code at all.
   *
   * A fixed-2dp money string like every other amount crossing this
   * boundary. '0.00' is a legitimate value, and is what an exempt or
   * zero-rated supply produces.
   */
  taxAmount: string;
  lines: CreateInvoiceLineInput[];
}

/** One invoice a receipt settles, and by how much (FR-73). */
export interface ReceiptAllocationInput {
  invoiceId: string;
  amount: string;
}

export interface RecordReceiptInput {
  /** The receipt's anchor invoice — `Receipt.invoiceId` is NOT NULL and is
   * KEPT as the authoritative link whenever no allocation rows exist
   * (schema.prisma's allocation-section comment), so it is still required
   * even for a receipt spread across several invoices. */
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
  /** FR-73: one receipt may settle SEVERAL invoices. Omitted means the
   * pre-existing behaviour, unchanged — the whole amount settles
   * `invoiceId` and no allocation rows are written. When supplied, the
   * amounts must sum to exactly the receipt amount and none may exceed its
   * invoice's outstanding balance, because the entry credits Accounts
   * Receivable for the full amount and every cent of that credit has to
   * belong to a named invoice. */
  allocations?: ReceiptAllocationInput[];
}

/** Bad debt write-off, sales return, or sales discount (FR-74, FR-77,
 * AC-105a, AC-109) — the customer owes less, and no cash moves. */
export interface RecordCreditNoteInput {
  invoiceId: string;
  amount: string;
  kind: CreditNoteKind;
  /** Mandatory — a write-off with no stated reason is the entry an auditor
   * asks about first (same convention as BR-15's vatExemptReason). */
  reason: string;
  createdByFounderId: string;
  /** Defaults to today. */
  noteDate?: Date;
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

/**
 * Something that happened alongside a write that SUCCEEDED, and that the
 * founder needs to know about (FR-70).
 *
 * Not an error. The transaction committed; there is nothing to retry and
 * nothing to fix. An error would say the opposite, and would push a caller
 * into a failure branch for a record that exists.
 */
export interface PostingWarning {
  code: 'CREDIT_LIMIT_EXCEEDED';
  /** Plain language, ready to render. Names the figures — a warning that a
   * limit was exceeded without saying by how much makes the reader go and
   * look it up, which is the moment they stop reading warnings. */
  message: string;
  details: Record<string, string>;
}

/**
 * What `createInvoice` returns: the invoice, AND anything worth saying
 * about it.
 *
 * ── Why this is an envelope rather than a field on the invoice ─────────
 *
 * No 2xx response can be made impossible to ignore — 2xx means success and
 * this write succeeded, so a caller reading only a status code learns
 * nothing either way. What an envelope CAN do is make the payload
 * unreachable without stepping over the warnings: a caller that expects the
 * invoice at the top level gets `undefined` at its first field access,
 * immediately and loudly, instead of silently dropping a warning.
 *
 * This reshaped a response that had already shipped. That was acceptable
 * for exactly one reason, and it is worth writing down because it will stop
 * being true: THE ONLY CONSUMER IS OUR OWN WEB CLIENT, so `tsc` enumerates
 * every call site and the compiler does the work. The day an external
 * consumer exists, this endpoint needs a version rather than a quiet
 * reshape.
 */
export interface CreateInvoiceResult {
  /** Named `created`, not `invoice`: `InvoiceWithDue` already has an
   * `.invoice` inside it, and `result.invoice.invoice` reads like a
   * mistake. The HTTP envelope calls it `invoice` because the DTO there is
   * flat. */
  created: InvoiceWithDue;
  /** ALWAYS present, `[]` when there is nothing to say. An empty array is
   * a positive statement; an absent field is a question. */
  warnings: PostingWarning[];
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

  /** Atomic, and no longer a subledger-only write (C-05, AC-085, AC-104):
   * creates the invoice AND posts its issuing entry — debit Accounts
   * Receivable, credit revenue per line, credit TAX_PAYABLE for the VAT —
   * in one database transaction. This is the moment revenue is recognized;
   * it is no longer recognized when cash arrives. */
  /** Returns the invoice AND any warnings raised by creating it — see
   * `CreateInvoiceResult` for why the shape is an envelope. */
  createInvoice(input: CreateInvoiceInput): Promise<CreateInvoiceResult>;
  listInvoices(filter?: InvoiceListFilter): Promise<InvoiceDue[]>;
  /** Throws NotFoundError when no such Invoice exists. */
  getInvoice(id: string): Promise<InvoiceWithDue>;
  archiveInvoice(id: string): Promise<void>;

  /** Atomic: creates the receipt, its allocation rows, AND posts its
   * journal entry in one database transaction (founder decision
   * 2026-07-23).
   *
   * The entry is now debit money location / credit Accounts Receivable —
   * NOT revenue (AC-106). A customer payment is not a sale; the sale was
   * recognized when the invoice was issued. */
  recordReceipt(input: RecordReceiptInput): Promise<Receipt>;

  /** Atomic: creates the credit note AND posts it — debit Bad Debt
   * Expense / Sales Returns / Sales Discounts, credit Accounts Receivable
   * (FR-74, FR-77, AC-105a, AC-109). */
  recordCreditNote(input: RecordCreditNoteInput): Promise<CreditNote>;

  /** AR due and aging (DU-02). `asOf` defaults to now; given a past date,
   * the report excludes invoices issued after it and settlements dated
   * after it, so it is what was owed ON that day rather than today's
   * balances re-bucketed against old due dates. */
  getClientDueReport(asOf?: Date): Promise<ClientDueReport>;
}

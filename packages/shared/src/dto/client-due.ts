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
  archivedAt: IsoDateString | null;
  createdAt: IsoDateString;
}

export interface InvoiceLineDto {
  id: string;
  description: string;
  amount: MoneyString;
}

export interface ReceiptDto {
  id: string;
  invoiceId: string;
  amount: MoneyString;
  moneyAccountId: string;
  receivedDate: IsoDateString;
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
}

export interface UpdateClientInputDto {
  name?: string;
  contactInfo?: string;
}

export interface CreateInvoiceLineInputDto {
  description: string;
  amount: string;
}

export interface CreateInvoiceInputDto {
  clientId: string;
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
}

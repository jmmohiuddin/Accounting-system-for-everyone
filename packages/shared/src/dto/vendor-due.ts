import type { IsoDateString, MoneyString } from '../common.js';
import type { DueStatus } from './due-tracking.js';

/** Vendor Due (Architecture §14.2, founder decisions 2026-07-23). V1
 * minimal scope: Vendors, Bills, Bill Lines, Payments only. Mirrors
 * Client Due exactly where the rules match: no VAT anywhere (bills
 * carry no VAT), Bill.dueDate is always founder-supplied (no BR-10-style
 * fixed term exists for bills), and a Bill carries both an internal
 * system-assigned billNumber AND a free-text vendorReferenceNumber.
 * Every due/aging/overdue field below is computed live on every read,
 * never stored. */

export interface VendorDto {
  id: string;
  name: string;
  contactInfo: string | null;
  /** FR-80 parity with ClientDto — a vendor carried a name and one
   * free-text field while a client carried six. */
  companyName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  logoUrl: string | null;
  notes: string | null;
  /** FR-70. Days from the bill date; a bill with no due date of its own is
   * dated by this. */
  paymentTermDays: number;
  /** FR-70. `null` means NO LIMIT AGREED — not a limit of zero, which is
   * "cash only". A 2dp string when set (Architecture §31). */
  creditLimit: MoneyString | null;
  archivedAt: IsoDateString | null;
  createdAt: IsoDateString;
}

export interface BillLineDto {
  id: string;
  description: string;
  amount: MoneyString;
}

export interface PaymentDto {
  id: string;
  billId: string;
  amount: MoneyString;
  moneyAccountId: string;
  paidDate: IsoDateString;
  journalEntryId: string;
  createdByFounderId: string;
  createdAt: IsoDateString;
}

export interface BillDto {
  id: string;
  vendorId: string;
  billNumber: string;
  /** The vendor's own invoice/reference number, exactly as printed on
   * their bill — free text, never validated. */
  vendorReferenceNumber: string | null;
  billDate: IsoDateString;
  /** Always founder-supplied at creation — never computed or defaulted
   * (unlike InvoiceDto.dueDate, which is always issueDate + 15 days). */
  dueDate: IsoDateString;
  categoryAccountId: string;
  subtotal: MoneyString;
  createdByFounderId: string;
  archivedAt: IsoDateString | null;
  createdAt: IsoDateString;

  /** Live-computed (never stored) — equal to subtotal (no VAT). */
  totalAmount: MoneyString;
  /** Live-computed — sum of every payment against this bill. */
  totalPaid: MoneyString;
  /** Live-computed — totalAmount − totalPaid. */
  outstandingAmount: MoneyString;
  status: DueStatus;
  /** True only when outstandingAmount > 0 and past dueDate. */
  overdue: boolean;
}

export interface BillWithDetailsDto extends BillDto {
  lines: BillLineDto[];
  payments: PaymentDto[];
}

export interface VendorDueDto {
  vendor: VendorDto;
  /** Sum of every outstanding (not fully paid) bill's outstandingAmount
   * for this vendor. */
  totalDue: MoneyString;
  bills: BillDto[];
}

export interface VendorDueReportDto {
  companyTotalDue: MoneyString;
  overdueTotal: MoneyString;
  aging: import('./due-tracking.js').AgingBucketDto[];
  vendors: VendorDueDto[];
}

export interface CreateVendorInputDto {
  name: string;
  contactInfo?: string;
}

export interface UpdateVendorInputDto {
  name?: string;
  contactInfo?: string;
}

export interface CreateBillLineInputDto {
  description: string;
  amount: string;
}

export interface CreateBillInputDto {
  vendorId: string;
  categoryAccountCode: string;
  /** YYYY-MM-DD; defaults to today. */
  billDate?: string;
  /** YYYY-MM-DD; mandatory — founder-supplied, never defaulted. */
  dueDate: string;
  vendorReferenceNumber?: string;
  lines: CreateBillLineInputDto[];
}

export interface RecordPaymentInputDto {
  amount: string;
  moneyAccountId: string;
  /** YYYY-MM-DD; defaults to today. */
  paidDate?: string;
}

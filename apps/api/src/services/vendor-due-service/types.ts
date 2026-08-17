import type {
  Bill,
  BillLine,
  Payment,
  Prisma,
  Vendor,
  VendorCreditNote,
  VendorCreditNoteKind,
} from '@prisma/client';
import type { AgingBucket, DueStatus } from '../due-tracking/types.js';

/** FR-80 — the same fields a Client accepts, because FR-80 says vendors
 * mirror customers and it was about 30% true. Plus FR-70's terms and
 * credit limit, which both parties now carry. */
export interface CreateVendorInput {
  name: string;
  contactInfo?: string;
  companyName?: string;
  phone?: string;
  email?: string;
  address?: string;
  logoUrl?: string;
  notes?: string;
  /** Omitted takes the column default (15). */
  paymentTermDays?: number;
  /** A 2dp decimal string, or `null` for NO LIMIT AGREED — which is not
   * the same as a limit of zero. */
  creditLimit?: string | null;
}

export interface UpdateVendorInput {
  name?: string;
  contactInfo?: string;
  companyName?: string;
  phone?: string;
  email?: string;
  address?: string;
  logoUrl?: string;
  notes?: string;
  paymentTermDays?: number;
  creditLimit?: string | null;
}

export interface CreateBillLineInput {
  description: string;
  amount: string;
}

export interface CreateBillInput {
  vendorId: string;
  categoryAccountCode: string;
  createdByFounderId: string;
  /** Defaults to today. */
  billDate?: Date;
  /**
   * ── SUPERSEDED, not deleted ─────────────────────────────────────────
   *
   * This was MANDATORY, founder-supplied, never defaulted or computed —
   * founder decision 2026-07-23, verbatim: "Bills use a founder-supplied
   * due date. Do not assume a default payment term." That was correct
   * while there was nowhere to record a vendor's terms.
   *
   * FR-70 (2026-08-17) added `vendors.paymentTermDays` and changed the
   * premise, so the field is now OPTIONAL:
   *
   *   supplied → taken verbatim, exactly as before
   *   omitted  → billDate + the vendor's own `paymentTermDays`
   *
   * Optional-with-derivation rather than derived-only, deliberately. A
   * bill frequently carries a due date the vendor printed on it that is
   * not their standard terms; deriving always would refuse a fact the
   * founder is looking at. Deriving never is the daily typing FR-70
   * exists to remove. Both are wrong on their own.
   */
  dueDate?: Date;
  /** The vendor's own invoice/reference number, exactly as printed on
   * their bill — free text, never validated (founder decision
   * 2026-07-23). */
  vendorReferenceNumber?: string;
  lines: CreateBillLineInput[];
}

/** One bill a payment settles, and by how much (FR-82). */
export interface PaymentAllocationInput {
  billId: string;
  amount: string;
}

export interface RecordPaymentInput {
  /** The payment's anchor bill — `Payment.billId` is NOT NULL and is KEPT
   * as the authoritative link whenever no allocation rows exist, so it is
   * still required even for a payment spread across several bills. */
  billId: string;
  amount: string;
  moneyAccountId: string;
  createdByFounderId: string;
  /** Defaults to today. */
  paidDate?: Date;
  /** FR-82: one payment may settle SEVERAL bills. Omitted means the
   * pre-existing behaviour, unchanged — the whole amount settles `billId`
   * and no allocation rows are written. When supplied, the amounts must sum
   * to exactly the payment amount and none may exceed its bill's
   * outstanding balance, because the entry debits Accounts Payable for the
   * full amount and every cent of that debit has to belong to a named
   * bill. */
  allocations?: PaymentAllocationInput[];
}

/** The shared due-tracking module (services/due-tracking/) owns the
 * DueStatus/AgingBucketLabel/AgingBucket definitions — Client Due and
 * Vendor Due both use the exact same three values and bucket labels
 * (founder decision 2026-07-23: due/aging calculation is genuinely
 * shared infrastructure). */
export type BillDueStatus = DueStatus;

export interface BillDue {
  bill: Bill;
  totalAmount: Prisma.Decimal;
  totalPaid: Prisma.Decimal;
  outstandingAmount: Prisma.Decimal;
  status: BillDueStatus;
  /** True only when outstandingAmount > 0 AND past dueDate. */
  overdue: boolean;
}

export interface BillWithDue extends BillDue {
  lines: BillLine[];
  payments: Payment[];
}

export interface VendorDue {
  vendor: Vendor;
  totalDue: Prisma.Decimal;
  bills: BillDue[];
}

export interface VendorDueReport {
  companyTotalDue: Prisma.Decimal;
  overdueTotal: Prisma.Decimal;
  aging: AgingBucket[];
  vendors: VendorDue[];
}

export interface BillListFilter {
  vendorId?: string;
  includeArchived?: boolean;
}

/**
 * Vendor Due (Architecture §14.2). V1 minimal scope, mirroring Client
 * Due exactly where the rules match: no VAT/withholding model anywhere
 * (founder decision 2026-07-23 — bills carry no VAT at all, unlike
 * Invoices), Bill.dueDate is always founder-supplied (no BR-10-style
 * fixed term exists for bills), and a Bill carries both an internal
 * system-assigned billNumber AND a free-text vendorReferenceNumber.
 * Every due/aging/overdue figure is computed live on every call, never
 * stored, via the same shared services/due-tracking/ module Client Due
 * uses (founder decision 2026-07-23: "Extract only the genuinely shared
 * infrastructure: Due calculation, Aging calculation... Keep
 * repositories, CRUD services and UnitOfWork separate").
 */
export interface VendorDueService {
  createVendor(input: CreateVendorInput): Promise<Vendor>;
  listVendors(includeArchived?: boolean): Promise<Vendor[]>;
  /** Throws NotFoundError when no such Vendor exists. */
  getVendor(id: string): Promise<Vendor>;
  updateVendor(id: string, input: UpdateVendorInput): Promise<Vendor>;
  archiveVendor(id: string): Promise<void>;

  /** Atomic, and no longer a subledger-only write (AC-086, AC-110):
   * creates the bill AND posts its recording entry — debit the expense
   * category, credit Accounts Payable — in one database transaction. This
   * is the moment the expense is recognized; it is no longer recognized
   * when cash leaves. */
  createBill(input: CreateBillInput): Promise<BillWithDue>;
  listBills(filter?: BillListFilter): Promise<BillDue[]>;
  /** Throws NotFoundError when no such Bill exists. */
  getBill(id: string): Promise<BillWithDue>;
  archiveBill(id: string): Promise<void>;

  /** Atomic: creates the payment, its allocation rows, AND posts its
   * journal entry in one database transaction (founder decision
   * 2026-07-23). Unlike a Receipt, this is an outflow — subject to the
   * Two-Check Rule/BR-19, so this can legitimately reject with an
   * insufficient-funds error.
   *
   * The entry is now debit Accounts Payable / credit money location — NOT
   * an expense (AC-111). Paying a supplier is not a new cost; the cost was
   * recognized when the bill was recorded. */
  recordPayment(input: RecordPaymentInput): Promise<Payment>;

  /** AP due and aging (DU-02). `asOf` defaults to now; given a past date,
   * the report excludes bills dated after it and payments dated after it,
   * so it is what was owed ON that day. */
  getVendorDueReport(asOf?: Date): Promise<VendorDueReport>;

  /** FR-87 — record a vendor's credit note against a bill. Atomic: the row
   * and its journal entry commit together (debit Accounts Payable, credit
   * the contra-expense account). */
  recordVendorCreditNote(input: RecordVendorCreditNoteInput): Promise<VendorCreditNote>;
}

/**
 * FR-87 — a vendor's credit note. The payables mirror of
 * `RecordCreditNoteInput`.
 */
export interface RecordVendorCreditNoteInput {
  billId: string;
  amount: string;
  kind: VendorCreditNoteKind;
  /** Mandatory, and rejected when blank — see the service. */
  reason: string;
  /** Defaults to today. */
  noteDate?: Date;
  createdByFounderId: string;
}

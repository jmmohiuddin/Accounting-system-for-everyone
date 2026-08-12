import {
  AccountType,
  AssetCategory,
  AssetStatus,
  DealStatus,
  EquitySubtype,
  JournalEntryType,
  MoneyAccountType,
  ReconciliationMatchType,
  ReconciliationResolution,
  ReconciliationStatus,
  RecurringCycle,
} from '@prisma/client';
import { z } from 'zod';

/**
 * Zod mirrors of the api-contracts DTO interfaces, used as route RESPONSE
 * schemas. Two jobs, one source of truth with the validator:
 *  1. They generate the OpenAPI document (fastify-type-provider-zod), so
 *     the spec documents real response shapes, not hand-maintained prose.
 *  2. The response serializer enforces them: a field not in the schema is
 *     stripped from the response — a structural guarantee that a future
 *     mapper mistake cannot leak a persistence field (e.g. passwordHash)
 *     to a client.
 *
 * Money fields are always strings (fixed 2dp — Architecture §31); the
 * regex documents and enforces that at the boundary.
 */

export const MoneyString = z.string().regex(/^-?\d+\.\d{2}$/);
export const IsoDateString = z.string();
export const UuidString = z.string().uuid();

export const JournalLineDtoSchema = z.object({
  id: UuidString,
  accountId: UuidString,
  debit: MoneyString,
  credit: MoneyString,
  moneyAccountId: UuidString.nullable(),
  founderId: UuidString.nullable(),
});

export const JournalEntryDtoSchema = z.object({
  id: UuidString,
  referenceNumber: z.string(),
  entryType: z.nativeEnum(JournalEntryType),
  entryDate: IsoDateString,
  serverCreatedAt: IsoDateString,
  createdByFounderId: UuidString,
  reason: z.string().nullable(),
  reversalOfEntryId: UuidString.nullable(),
  sourceEntryId: UuidString.nullable(),
  lines: z.array(JournalLineDtoSchema),
});

export const MoneyAccountDtoSchema = z.object({
  id: UuidString,
  type: z.nativeEnum(MoneyAccountType),
  name: z.string(),
  balance: MoneyString,
  archivedAt: IsoDateString.nullable(),
});

export const AccountSummaryDtoSchema = z.object({
  id: UuidString,
  code: z.string(),
  name: z.string(),
  type: z.nativeEnum(AccountType),
  equitySubtype: z.nativeEnum(EquitySubtype).nullable(),
  founderId: UuidString.nullable(),
  archivedAt: IsoDateString.nullable(),
});

export const FounderSummaryDtoSchema = z.object({
  id: UuidString,
  name: z.string(),
  mfaEnabled: z.boolean(),
});

export const FounderProfileDtoSchema = z.object({
  founderId: UuidString,
  founderName: z.string(),
  capitalBalance: MoneyString,
  profitShareBalance: MoneyString,
  totalEquity: MoneyString,
});

export const TimelineEntryDtoSchema = z.object({
  id: UuidString,
  referenceNumber: z.string(),
  entryType: z.nativeEnum(JournalEntryType),
  date: IsoDateString,
  description: z.string(),
  amount: MoneyString.nullable(),
  founderId: UuidString.nullable(),
  reversalOfEntryId: UuidString.nullable(),
});

export const TrialBalanceDtoSchema = z.object({
  asOf: IsoDateString,
  lines: z.array(
    z.object({
      accountCode: z.string(),
      accountName: z.string(),
      type: z.nativeEnum(AccountType),
      debitBalance: MoneyString,
      creditBalance: MoneyString,
    }),
  ),
  totalDebit: MoneyString,
  totalCredit: MoneyString,
  balanced: z.boolean(),
});

const FounderEquityStatementLineDtoSchema = z.object({
  date: IsoDateString,
  referenceNumber: z.string(),
  entryType: z.nativeEnum(JournalEntryType),
  amount: MoneyString,
  runningBalance: MoneyString,
});

export const FounderEquityStatementDtoSchema = z.object({
  founderId: UuidString,
  founderName: z.string(),
  capitalEntries: z.array(FounderEquityStatementLineDtoSchema),
  profitShareEntries: z.array(FounderEquityStatementLineDtoSchema),
  closingCapital: MoneyString,
  closingProfitShare: MoneyString,
});

const ProfitAndLossLineDtoSchema = z.object({
  accountCode: z.string(),
  accountName: z.string(),
  amount: MoneyString,
});

export const ProfitAndLossDtoSchema = z.object({
  startDate: IsoDateString,
  endDate: IsoDateString,
  revenueLines: z.array(ProfitAndLossLineDtoSchema),
  totalRevenue: MoneyString,
  expenseLines: z.array(ProfitAndLossLineDtoSchema),
  totalExpense: MoneyString,
  operatingProfit: MoneyString,
  otherIncomeLines: z.array(ProfitAndLossLineDtoSchema),
  totalOtherIncome: MoneyString,
  otherExpenseLines: z.array(ProfitAndLossLineDtoSchema),
  totalOtherExpense: MoneyString,
  netProfit: MoneyString,
});

export const DocumentDtoSchema = z.object({
  id: UuidString,
  originalFilename: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  documentType: z.string(),
  linkedEntityType: z.string(),
  linkedEntityId: UuidString,
  uploadedByFounderId: UuidString,
  versionOfDocumentId: UuidString.nullable(),
  archivedAt: IsoDateString.nullable(),
  createdAt: IsoDateString,
});

export const VatSummaryDtoSchema = z.object({
  startDate: IsoDateString,
  endDate: IsoDateString,
  vatCollected: MoneyString,
  vatPayableBalance: MoneyString,
});

export const MoneySnapshotDtoSchema = z.object({
  moneyLocations: z.array(
    z.object({
      moneyAccountId: UuidString,
      name: z.string(),
      type: z.nativeEnum(MoneyAccountType),
      balance: MoneyString,
    }),
  ),
  totalLiquid: MoneyString,
  totalAssets: MoneyString,
  totalNetWorth: MoneyString,
});

export const RunwayDtoSchema = z.object({
  liquidBalance: MoneyString,
  avgMonthlyExpense: MoneyString,
  runwayMonths: z.string().nullable(),
});

export const TagDtoSchema = z.object({
  id: UuidString,
  name: z.string(),
  archivedAt: IsoDateString.nullable(),
});

export const EntityTagDtoSchema = z.object({
  id: UuidString,
  tagId: UuidString,
  entityType: z.string(),
  entityId: UuidString,
  tag: TagDtoSchema,
});

export const AuditEventDtoSchema = z.object({
  id: UuidString,
  sequence: z.string(),
  eventType: z.string(),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  founderId: UuidString.nullable(),
  payload: z.unknown(),
  occurredAt: IsoDateString,
  requestId: z.string().nullable(),
  correlationId: z.string().nullable(),
  prevHash: z.string().nullable(),
  hash: z.string(),
});

export const StatementImportDtoSchema = z.object({
  id: UuidString,
  moneyAccountId: UuidString,
  periodStart: IsoDateString,
  periodEnd: IsoDateString,
  openingBalance: MoneyString,
  closingBalance: MoneyString,
  fileName: z.string(),
  status: z.nativeEnum(ReconciliationStatus),
  completedAt: IsoDateString.nullable(),
  importedByFounderId: UuidString,
  createdAt: IsoDateString,
});

export const StatementLineDtoSchema = z.object({
  id: UuidString,
  statementImportId: UuidString,
  date: IsoDateString,
  amount: MoneyString,
  description: z.string(),
  externalReference: z.string().nullable(),
});

export const ReconciliationMatchDtoSchema = z.object({
  id: UuidString,
  moneyAccountId: UuidString,
  statementLineId: UuidString.nullable(),
  journalLineId: UuidString.nullable(),
  matchType: z.nativeEnum(ReconciliationMatchType),
  resolution: z.nativeEnum(ReconciliationResolution),
  resultingJournalEntryId: UuidString.nullable(),
  notes: z.string().nullable(),
  resolvedByFounderId: UuidString.nullable(),
  resolvedAt: IsoDateString.nullable(),
  createdAt: IsoDateString,
});

export const ReconciliationWorkspaceDtoSchema = z.object({
  statementImport: StatementImportDtoSchema,
  statementLines: z.array(StatementLineDtoSchema),
  matches: z.array(ReconciliationMatchDtoSchema),
});

export const ReconciliationReportDtoSchema = z.object({
  id: UuidString,
  statementImportId: UuidString,
  openingBalance: MoneyString,
  closingBalance: MoneyString,
  confirmedTotal: MoneyString,
  outstandingTotal: MoneyString,
  adjustedBookBalance: MoneyString,
  difference: MoneyString,
  unknownCount: z.number().int(),
  duplicateCount: z.number().int(),
  anomalyCount: z.number().int(),
  correctionCount: z.number().int(),
  generatedByFounderId: UuidString,
  createdAt: IsoDateString,
});

export const ImportStatementResultDtoSchema = z.object({
  statementImport: StatementImportDtoSchema,
  lineCount: z.number().int(),
  matched: z.number().int(),
  ambiguous: z.number().int(),
  duplicateCandidate: z.number().int(),
  statementAnomaly: z.number().int(),
  wrongAmount: z.number().int(),
  wrongDate: z.number().int(),
  unknown: z.number().int(),
  outstanding: z.number().int(),
});

// ── Client Due (Architecture §14.1, founder decisions 2026-07-23) ──────

export const ClientDtoSchema = z.object({
  id: UuidString,
  name: z.string(),
  contactInfo: z.string().nullable(),
  companyName: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  address: z.string().nullable(),
  logoUrl: z.string().nullable(),
  notes: z.string().nullable(),
  archivedAt: IsoDateString.nullable(),
  createdAt: IsoDateString,
});

export const InvoiceLineDtoSchema = z.object({
  id: UuidString,
  description: z.string(),
  quantity: z.string().nullable(),
  unitPrice: MoneyString.nullable(),
  amount: MoneyString,
});

export const ReceiptDtoSchema = z.object({
  id: UuidString,
  invoiceId: UuidString,
  amount: MoneyString,
  moneyAccountId: UuidString,
  receivedDate: IsoDateString,
  method: z.string().nullable(),
  note: z.string().nullable(),
  journalEntryId: UuidString,
  createdByFounderId: UuidString,
  createdAt: IsoDateString,
});

const InvoiceDueStatusSchema = z.enum(['UNPAID', 'PARTIALLY_PAID', 'PAID']);

export const InvoiceDtoSchema = z.object({
  id: UuidString,
  clientId: UuidString,
  dealId: UuidString.nullable(),
  invoiceNumber: z.string(),
  issueDate: IsoDateString,
  dueDate: IsoDateString,
  revenueAccountId: UuidString,
  subtotal: MoneyString,
  vatExempt: z.boolean(),
  vatExemptReason: z.string().nullable(),
  vatAmount: MoneyString,
  createdByFounderId: UuidString,
  archivedAt: IsoDateString.nullable(),
  createdAt: IsoDateString,
  totalAmount: MoneyString,
  totalReceived: MoneyString,
  outstandingAmount: MoneyString,
  status: InvoiceDueStatusSchema,
  overdue: z.boolean(),
  paymentPercentage: z.number(),
});

export const InvoiceWithDetailsDtoSchema = InvoiceDtoSchema.extend({
  lines: z.array(InvoiceLineDtoSchema),
  receipts: z.array(ReceiptDtoSchema),
});

const AgingBucketLabelSchema = z.enum(['CURRENT', '1-30', '31-60', '61-90', '90+']);

export const AgingBucketDtoSchema = z.object({
  label: AgingBucketLabelSchema,
  amount: MoneyString,
});

export const ClientDueDtoSchema = z.object({
  client: ClientDtoSchema,
  totalDue: MoneyString,
  invoices: z.array(InvoiceDtoSchema),
});

export const ClientDueReportDtoSchema = z.object({
  companyTotalDue: MoneyString,
  overdueTotal: MoneyString,
  aging: z.array(AgingBucketDtoSchema),
  clients: z.array(ClientDueDtoSchema),
});

// ── Vendor Due (Architecture §14.2, founder decisions 2026-07-23) ──────

export const VendorDtoSchema = z.object({
  id: UuidString,
  name: z.string(),
  contactInfo: z.string().nullable(),
  archivedAt: IsoDateString.nullable(),
  createdAt: IsoDateString,
});

export const BillLineDtoSchema = z.object({
  id: UuidString,
  description: z.string(),
  amount: MoneyString,
});

export const PaymentDtoSchema = z.object({
  id: UuidString,
  billId: UuidString,
  amount: MoneyString,
  moneyAccountId: UuidString,
  paidDate: IsoDateString,
  journalEntryId: UuidString,
  createdByFounderId: UuidString,
  createdAt: IsoDateString,
});

const BillDueStatusSchema = z.enum(['UNPAID', 'PARTIALLY_PAID', 'PAID']);

export const BillDtoSchema = z.object({
  id: UuidString,
  vendorId: UuidString,
  billNumber: z.string(),
  vendorReferenceNumber: z.string().nullable(),
  billDate: IsoDateString,
  dueDate: IsoDateString,
  categoryAccountId: UuidString,
  subtotal: MoneyString,
  createdByFounderId: UuidString,
  archivedAt: IsoDateString.nullable(),
  createdAt: IsoDateString,
  totalAmount: MoneyString,
  totalPaid: MoneyString,
  outstandingAmount: MoneyString,
  status: BillDueStatusSchema,
  overdue: z.boolean(),
});

export const BillWithDetailsDtoSchema = BillDtoSchema.extend({
  lines: z.array(BillLineDtoSchema),
  payments: z.array(PaymentDtoSchema),
});

export const VendorDueDtoSchema = z.object({
  vendor: VendorDtoSchema,
  totalDue: MoneyString,
  bills: z.array(BillDtoSchema),
});

export const VendorDueReportDtoSchema = z.object({
  companyTotalDue: MoneyString,
  overdueTotal: MoneyString,
  aging: z.array(AgingBucketDtoSchema),
  vendors: z.array(VendorDueDtoSchema),
});

// ── Company Asset Register (Architecture §13, founder decisions 2026-07-27) ──

export const AssetDtoSchema = z.object({
  id: UuidString,
  name: z.string(),
  category: z.nativeEnum(AssetCategory),
  status: z.nativeEnum(AssetStatus),
  purchaseDate: IsoDateString,
  cost: MoneyString,
  notes: z.string().nullable(),
  acquisitionJournalEntryId: UuidString,
  createdByFounderId: UuidString,
  disposalJournalEntryId: UuidString.nullable(),
  disposalProceeds: MoneyString.nullable(),
  disposedAt: IsoDateString.nullable(),
  disposedByFounderId: UuidString.nullable(),
  archivedAt: IsoDateString.nullable(),
  createdAt: IsoDateString,
});

// ── Subscriptions & Renewals Register (Architecture §15, founder decisions 2026-07-30) ──

export const SubscriptionDtoSchema = z.object({
  id: UuidString,
  name: z.string(),
  vendorId: UuidString.nullable(),
  categoryAccountId: UuidString,
  amount: MoneyString,
  cycle: z.nativeEnum(RecurringCycle),
  nextRenewalDate: IsoDateString,
  moneyAccountId: UuidString,
  owningFounderId: UuidString,
  createdByFounderId: UuidString,
  archivedAt: IsoDateString.nullable(),
  createdAt: IsoDateString,
});

const SubscriptionRenewalDtoSchema = z.object({
  id: UuidString,
  amount: MoneyString,
  renewalDate: IsoDateString,
  journalEntryId: UuidString,
  createdByFounderId: UuidString,
  createdAt: IsoDateString,
});

export const SubscriptionWithRenewalsDtoSchema = SubscriptionDtoSchema.extend({
  renewals: z.array(SubscriptionRenewalDtoSchema),
});

export const SubscriptionListResponseDtoSchema = z.object({
  items: z.array(SubscriptionDtoSchema),
  reminderWindowDays: z.number().int().nonnegative(),
});

// ── Client Management & Business Operations (founder decisions 2026-07-31/2026-08-09) ──

export const DealDtoSchema = z.object({
  id: UuidString,
  clientId: UuidString,
  title: z.string(),
  description: z.string().nullable(),
  totalValue: MoneyString,
  startDate: IsoDateString,
  expectedDeliveryDate: IsoDateString.nullable(),
  paymentTerms: z.string().nullable(),
  deliverables: z.string().nullable(),
  includedFeatures: z.string().nullable(),
  notes: z.string().nullable(),
  status: z.nativeEnum(DealStatus),
  createdByFounderId: UuidString,
  completedAt: IsoDateString.nullable(),
  archivedAt: IsoDateString.nullable(),
  createdAt: IsoDateString,
});

export const OfficeExpenseDtoSchema = z.object({
  id: UuidString,
  date: IsoDateString,
  category: z.string(),
  description: z.string().nullable(),
  amount: MoneyString,
  moneyAccountId: UuidString,
  responsiblePerson: z.string(),
  note: z.string().nullable(),
  journalEntryId: UuidString,
  createdByFounderId: UuidString,
  archivedAt: IsoDateString.nullable(),
  createdAt: IsoDateString,
});

export const MoneyDepositDtoSchema = z.object({
  id: UuidString,
  date: IsoDateString,
  amount: MoneyString,
  moneyAccountId: UuidString,
  reason: z.enum(['OWNER_CAPITAL', 'CLIENT_PAYMENT', 'OTHER_INCOME', 'FOUNDER_LOAN']),
  relatedFounderId: UuidString.nullable(),
  note: z.string().nullable(),
  journalEntryId: UuidString,
  createdByFounderId: UuidString,
  archivedAt: IsoDateString.nullable(),
  createdAt: IsoDateString,
});

export const BudgetDtoSchema = z.object({
  id: UuidString,
  categoryAccountId: UuidString,
  categoryAccountCode: z.string(),
  categoryAccountName: z.string(),
  month: IsoDateString,
  amount: MoneyString,
  used: MoneyString,
  remaining: MoneyString,
  usedPercentage: z.number(),
  status: z.enum(['OK', 'WARNING', 'EXCEEDED']),
  createdByFounderId: UuidString,
  archivedAt: IsoDateString.nullable(),
  createdAt: IsoDateString,
});

const ClientActivityTypeSchema = z.enum([
  'DEAL_CREATED',
  'DEAL_COMPLETED',
  'INVOICE_CREATED',
  'PAYMENT_RECEIVED',
  'INVOICE_PAID',
  'NOTE_UPDATED',
]);

export const ClientActivityItemDtoSchema = z.object({
  type: ClientActivityTypeSchema,
  occurredAt: IsoDateString,
  summary: z.string(),
  dealId: UuidString.optional(),
  invoiceId: UuidString.optional(),
  receiptId: UuidString.optional(),
});

/** Standard cursor-paginated envelope (api-contracts/common.ts). */
export function paginatedSchema<T extends z.ZodTypeAny>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}

export const PaginationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().optional(),
});

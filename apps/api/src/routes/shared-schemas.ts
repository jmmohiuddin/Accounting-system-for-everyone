import {
  AccountType,
  AdjustmentStatus,
  AssetClass,
  AssetStatus,
  DepreciationMethod,
  GoverningLife,
  DealStatus,
  EquitySubtype,
  JournalEntryType,
  MoneyAccountType,
  ReconciliationMatchType,
  ReconciliationResolution,
  ReconciliationStatus,
  RecurringCycle,
  AccountRole,
  LiquidityClass,
  IncomeStatementClass,
  CashFlowClass,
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

/**
 * ── This object is a WIRE FILTER, not documentation ─────────────────────
 *
 * The serializer ENFORCES it (see this file's header), so a field the DTO
 * maps and this schema omits is silently REMOVED from the response. That is
 * exactly what is wanted when the field is `passwordHash`. It is a
 * data-loss bug when the field is one the product needs, and it fails in
 * the nastiest available way: the mapper is correct, the column is
 * populated, nothing throws, and the value disappears between the service
 * and the wire.
 *
 * It has now happened here once. `sourceType`, `sourceId` and
 * `reversedByEntryId` were added to `JournalEntryDto` and mapped by
 * `toJournalEntryDto`, and were not added below — so `GET /journal/:id`
 * returned every entry with its origin stripped. FR-46 ("every entry states
 * its origin") rendered nothing, and FR-42's cross-link worked from the
 * reversal's side only: an entry's own page could never show that it had
 * been corrected.
 *
 * Anyone adding a field to `packages/shared/src/dto/journal.ts` edits this
 * object in the same change. `test/api/journal-response-shape.test.ts` is
 * what catches a miss — it asserts the response body's own `Object.keys`
 * through the real route, because a test written against
 * `toJournalEntryDto` only ever exercises the half that already works.
 */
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
  /** FR-46 provenance. `sourceType` is a free-form producer name
   * ('RECEIPT', 'INVOICE', 'close-run' …) — deliberately not a uuid and not
   * an enum; `sourceId` is that producer's row id, a uuid column. */
  sourceType: z.string().nullable(),
  sourceId: UuidString.nullable(),
  /** FR-42. Null both when the entry was never corrected and when the
   * caller's query did not load the relation — `toJournalEntryDto` is
   * explicit that those two must not be told apart by the DTO. */
  reversedByEntryId: UuidString.nullable(),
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
  systemRole: z.nativeEnum(AccountRole).nullable(),
  liquidityClass: z.nativeEnum(LiquidityClass).nullable(),
  incomeStatementClass: z.nativeEnum(IncomeStatementClass).nullable(),
  cashFlowClass: z.nativeEnum(CashFlowClass).nullable(),
  parentAccountId: UuidString.nullable(),
  isContra: z.boolean(),
  contraOfAccountId: UuidString.nullable(),
  isSystem: z.boolean(),
  /// Derived from `type` by the API, never stored (AC-029) — sent so the
  /// client can label a balance without re-deriving the convention (A6).
  normalBalance: z.enum(['DEBIT', 'CREDIT']),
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

// ── The primary financial statements (M16, FR-150…FR-158) ───────────────

/**
 * Every money figure on a statement carries both its plain signed value and
 * the way a financial statement prints it — negatives in parentheses
 * (RS-11 / GAC-11). `display` is not a MoneyString and must not be
 * validated as one: "(1234.50)" is exactly what it is supposed to look
 * like.
 */
const StatementFigureDtoSchema = z.object({
  value: MoneyString,
  display: z.string(),
  comparativeValue: MoneyString.nullable(),
  comparativeDisplay: z.string().nullable(),
  variance: MoneyString.nullable(),
  varianceDisplay: z.string().nullable(),
});

const PresentedMoneyDtoSchema = z.object({ value: MoneyString, display: z.string() });

const StatementHeaderDtoSchema = z.object({
  statement: z.enum([
    'TRIAL_BALANCE',
    'BALANCE_SHEET',
    'INCOME_STATEMENT',
    'STATEMENT_OF_RETAINED_EARNINGS',
    // FR-154. This list is a wire FILTER, not documentation (see this file's
    // header): a statement kind missing from it does not get relabelled, it
    // fails serialisation and takes the whole response down with it.
    'CASH_FLOW_STATEMENT',
  ]),
  title: z.string(),
  basis: z.enum(['ACCRUAL', 'CASH']),
  basisNote: z.string(),
  asOf: IsoDateString.nullable(),
  comparativeAsOf: IsoDateString.nullable(),
  periodStart: IsoDateString.nullable(),
  periodEnd: IsoDateString.nullable(),
  comparativePeriodStart: IsoDateString.nullable(),
  comparativePeriodEnd: IsoDateString.nullable(),
  generatedAt: IsoDateString,
});

const StatementTieOutDtoSchema = z.object({
  label: z.string(),
  left: PresentedMoneyDtoSchema,
  leftLabel: z.string(),
  right: PresentedMoneyDtoSchema,
  rightLabel: z.string(),
  difference: PresentedMoneyDtoSchema,
  agrees: z.boolean(),
  verdict: z.string(),
});

export const TrialBalanceDtoSchema = z.object({
  header: StatementHeaderDtoSchema,
  asOf: IsoDateString,
  scope: z.enum(['ADJUSTED', 'UNADJUSTED']),
  lines: z.array(
    z.object({
      accountId: UuidString,
      accountCode: z.string(),
      accountName: z.string(),
      type: z.nativeEnum(AccountType),
      debitBalance: MoneyString,
      creditBalance: MoneyString,
      isAbnormal: z.boolean(),
      abnormalExplanation: z.string().nullable(),
    }),
  ),
  totalDebit: MoneyString,
  totalCredit: MoneyString,
  balanced: z.boolean(),
  verdict: z.string(),
  limitations: z.object({
    summary: z.string(),
    cannotCatch: z.array(z.object({ mistake: z.string(), whyItStillBalances: z.string() })),
    whatCatchesThem: z.string(),
  }),
});

// ── The ledger (FR-50…FR-53) ───────────────────────────────────────────
//
// A ledger has its own header rather than reusing `StatementHeaderDtoSchema`:
// `StatementKindDto` enumerates the four primary statements and a ledger is
// not one of them, and a ledger is always a PERIOD — an "as at" ledger has
// no opening balance to reconcile against, so the statement header's date
// fields would be permanent nulls claiming options that do not exist.

const NormalBalanceSchema = z.enum(['DEBIT', 'CREDIT']);

const LedgerHeaderDtoSchema = z.object({
  statement: z.enum(['ACCOUNT_LEDGER', 'GENERAL_LEDGER']),
  title: z.string(),
  basis: z.enum(['ACCRUAL', 'CASH']),
  basisNote: z.string(),
  periodStart: IsoDateString,
  periodEnd: IsoDateString,
  generatedAt: IsoDateString,
});

const LedgerLineDtoSchema = z.object({
  lineId: UuidString,
  entryId: UuidString,
  referenceNumber: z.string(),
  entryDate: IsoDateString,
  entryType: z.nativeEnum(JournalEntryType),
  reason: z.string().nullable(),
  sourceType: z.string().nullable(),
  sourceId: UuidString.nullable(),
  isAdjusting: z.boolean(),
  isClosing: z.boolean(),
  debit: MoneyString,
  credit: MoneyString,
  movement: MoneyString,
  runningBalance: MoneyString,
  counterAccounts: z.array(
    z.object({ accountId: UuidString, accountCode: z.string(), accountName: z.string() }),
  ),
  isSplit: z.boolean(),
  counterAccountSummary: z.string(),
});

const TAccountSideLineDtoSchema = z.object({
  label: z.string(),
  amount: MoneyString,
  entryId: UuidString.nullable(),
  entryDate: IsoDateString.nullable(),
  referenceNumber: z.string().nullable(),
});

const TAccountDtoSchema = z.object({
  accountId: UuidString,
  accountCode: z.string(),
  accountName: z.string(),
  accountType: z.nativeEnum(AccountType),
  normalBalance: NormalBalanceSchema,
  debits: z.array(TAccountSideLineDtoSchema),
  credits: z.array(TAccountSideLineDtoSchema),
  debitTotal: MoneyString,
  creditTotal: MoneyString,
  balancingSide: NormalBalanceSchema.nullable(),
  balancingAmount: MoneyString,
  closingSide: NormalBalanceSchema.nullable(),
  closingAmount: MoneyString,
  verdict: z.string(),
});

export const AccountLedgerDtoSchema = z.object({
  header: LedgerHeaderDtoSchema,
  accountId: UuidString,
  accountCode: z.string(),
  accountName: z.string(),
  accountType: z.nativeEnum(AccountType),
  normalBalance: NormalBalanceSchema,
  periodStart: IsoDateString,
  periodEnd: IsoDateString,
  openingBalance: MoneyString,
  lines: z.array(LedgerLineDtoSchema),
  totalDebits: MoneyString,
  totalCredits: MoneyString,
  netMovement: MoneyString,
  closingBalance: MoneyString,
  reconciliation: z.object({
    openingBalance: MoneyString,
    totalDebits: MoneyString,
    totalCredits: MoneyString,
    netMovement: MoneyString,
    closingBalance: MoneyString,
    independentClosingBalance: MoneyString,
    difference: MoneyString,
    reconciles: z.boolean(),
    verdict: z.string(),
  }),
  tAccount: TAccountDtoSchema,
});

export const GeneralLedgerDtoSchema = z.object({
  header: LedgerHeaderDtoSchema,
  periodStart: IsoDateString,
  periodEnd: IsoDateString,
  accounts: z.array(
    z.object({
      accountId: UuidString,
      accountCode: z.string(),
      accountName: z.string(),
      accountType: z.nativeEnum(AccountType),
      normalBalance: NormalBalanceSchema,
      openingBalance: MoneyString,
      lines: z.array(LedgerLineDtoSchema),
      totalDebits: MoneyString,
      totalCredits: MoneyString,
      netMovement: MoneyString,
      closingBalance: MoneyString,
      reconciles: z.boolean(),
    }),
  ),
  totalDebits: MoneyString,
  totalCredits: MoneyString,
  crossFootDifference: MoneyString,
  crossFootAgrees: z.boolean(),
  crossFootVerdict: z.string(),
  accountsWithActivity: z.number().int(),
  allAccountsReconcile: z.boolean(),
});

const BalanceSheetLineDtoSchema = z.object({
  accountId: UuidString.nullable(),
  accountCode: z.string().nullable(),
  accountName: z.string(),
  figure: StatementFigureDtoSchema,
  grossFigure: StatementFigureDtoSchema,
  contraLines: z.array(
    z.object({
      accountId: UuidString,
      accountCode: z.string(),
      accountName: z.string(),
      figure: StatementFigureDtoSchema,
    }),
  ),
  placement: z.enum(['CLASSIFIED', 'DEFAULTED', 'LOAN_SPLIT', 'DERIVED']),
  // FR-11 — the rollup travels beside the figure, never inside it.
  depth: z.number().int().nonnegative(),
  rolledUpFigure: StatementFigureDtoSchema,
});

const BalanceSheetSectionDtoSchema = z.object({
  title: z.string(),
  lines: z.array(BalanceSheetLineDtoSchema),
  total: StatementFigureDtoSchema,
});

export const BalanceSheetDtoSchema = z.object({
  header: StatementHeaderDtoSchema,
  currentAssets: BalanceSheetSectionDtoSchema,
  nonCurrentAssets: BalanceSheetSectionDtoSchema,
  totalAssets: StatementFigureDtoSchema,
  currentLiabilities: BalanceSheetSectionDtoSchema,
  longTermLiabilities: BalanceSheetSectionDtoSchema,
  totalLiabilities: StatementFigureDtoSchema,
  loans: z.object({
    available: z.boolean(),
    currentPortion: StatementFigureDtoSchema,
    longTermPortion: StatementFigureDtoSchema,
    total: StatementFigureDtoSchema,
    note: z.string(),
  }),
  equity: BalanceSheetSectionDtoSchema,
  retainedEarningsBlock: StatementFigureDtoSchema,
  totalEquity: StatementFigureDtoSchema,
  totalLiabilitiesAndEquity: StatementFigureDtoSchema,
  equation: StatementTieOutDtoSchema,
  cashTieOut: StatementTieOutDtoSchema,
});

// ── Cash Flow Statement (FR-154) ─────────────────────────────────────────

const CashFlowActivityDtoSchema = z.enum([
  'OPERATING',
  'INVESTING',
  'FINANCING',
  // Not a fourth kind of activity — there is no such thing. It is the
  // section for cash that moved against an account the chart has not
  // classified, and it exists so the sections always add up to the change
  // in the bank balance (TR-RPT-02).
  'UNCLASSIFIED',
]);

const CashFlowSectionDtoSchema = z.object({
  activity: CashFlowActivityDtoSchema,
  title: z.string(),
  lines: z.array(
    z.object({
      accountId: UuidString.nullable(),
      accountCode: z.string().nullable(),
      label: z.string(),
      figure: StatementFigureDtoSchema,
    }),
  ),
  total: StatementFigureDtoSchema,
  note: z.string().nullable(),
});

export const CashFlowStatementDtoSchema = z.object({
  header: StatementHeaderDtoSchema,
  beginningCash: StatementFigureDtoSchema,
  endingCash: StatementFigureDtoSchema,
  direct: z.object({
    presentationNote: z.string(),
    operating: CashFlowSectionDtoSchema,
    investing: CashFlowSectionDtoSchema,
    financing: CashFlowSectionDtoSchema,
    unclassified: CashFlowSectionDtoSchema,
    netChangeInCash: StatementFigureDtoSchema,
  }),
  indirect: z.object({
    presentationNote: z.string(),
    netIncome: StatementFigureDtoSchema,
    nonCashAdjustments: CashFlowSectionDtoSchema,
    reclassifiedItems: CashFlowSectionDtoSchema,
    workingCapitalChanges: CashFlowSectionDtoSchema,
    operatingTotal: StatementFigureDtoSchema,
    investing: CashFlowSectionDtoSchema,
    financing: CashFlowSectionDtoSchema,
    unclassified: CashFlowSectionDtoSchema,
    netChangeInCash: StatementFigureDtoSchema,
  }),
  comparison: z.array(
    z.object({
      activity: z.union([CashFlowActivityDtoSchema, z.literal('TOTAL')]),
      label: z.string(),
      direct: StatementFigureDtoSchema,
      indirect: StatementFigureDtoSchema,
      difference: StatementFigureDtoSchema,
      explanation: z.string(),
    }),
  ),
  presentationsAgree: StatementTieOutDtoSchema,
  movementTieOut: StatementTieOutDtoSchema,
  endingCashTieOut: StatementTieOutDtoSchema,
  notes: z.array(z.string()),
});

const IncomeStatementSectionDtoSchema = z.object({
  title: z.string(),
  lines: z.array(
    z.object({
      accountId: UuidString,
      accountCode: z.string(),
      accountName: z.string(),
      figure: StatementFigureDtoSchema,
      // FR-11 — see `BalanceSheetLineDtoSchema`.
      depth: z.number().int().nonnegative(),
      rolledUpFigure: StatementFigureDtoSchema,
    }),
  ),
  total: StatementFigureDtoSchema,
});

/** FR-155. Every amount is a fixed-2dp money string — the response schema
 * SERIALISES through itself, so a field missing here is a field stripped
 * from every client, not merely a validation gap. */
export const BasisAdjustmentSummaryDtoSchema = z.object({
  revenueRemoved: MoneyString,
  revenueAddedBack: MoneyString,
  expenseRemoved: MoneyString,
  expenseAddedBack: MoneyString,
  nonCashExpenseExcluded: MoneyString,
  notYetReTimed: MoneyString,
  unattributed: MoneyString,
});

export const CashBasisExplanationDtoSchema = z.object({
  adjustments: BasisAdjustmentSummaryDtoSchema,
  notes: z.array(z.string()),
});

export const IncomeStatementDtoSchema = z.object({
  header: StatementHeaderDtoSchema,
  cashBasis: CashBasisExplanationDtoSchema.nullable(),
  revenue: IncomeStatementSectionDtoSchema,
  salesReturns: StatementFigureDtoSchema,
  salesDiscounts: StatementFigureDtoSchema,
  netSales: StatementFigureDtoSchema,
  netSalesNote: z.string(),
  costOfGoodsSold: IncomeStatementSectionDtoSchema,
  cogsNote: z.string(),
  grossProfit: StatementFigureDtoSchema,
  grossProfitMarginPercent: z.string().nullable(),
  operatingExpenses: IncomeStatementSectionDtoSchema,
  operatingIncome: StatementFigureDtoSchema,
  otherIncome: IncomeStatementSectionDtoSchema,
  otherExpenses: IncomeStatementSectionDtoSchema,
  incomeBeforeTax: StatementFigureDtoSchema,
  incomeTaxExpense: StatementFigureDtoSchema,
  incomeTaxNote: z.string(),
  netIncome: StatementFigureDtoSchema,
});

export const StatementOfRetainedEarningsDtoSchema = z.object({
  header: StatementHeaderDtoSchema,
  beginningRetainedEarnings: StatementFigureDtoSchema,
  netIncome: StatementFigureDtoSchema,
  distributions: StatementFigureDtoSchema,
  otherMovements: StatementFigureDtoSchema,
  endingRetainedEarnings: StatementFigureDtoSchema,
  formula: z.string(),
  rollForwardTiesOut: z.boolean(),
  owners: z.array(
    z.object({
      founderId: UuidString,
      founderName: z.string(),
      beginningBalance: StatementFigureDtoSchema,
      earningsAllocated: StatementFigureDtoSchema,
      distributions: StatementFigureDtoSchema,
      otherMovements: StatementFigureDtoSchema,
      endingBalance: StatementFigureDtoSchema,
    }),
  ),
  bridge: z.object({
    fromStatement: z.literal('INCOME_STATEMENT'),
    fromPeriodStart: IsoDateString,
    fromPeriodEnd: IsoDateString,
    netIncomeConsumed: PresentedMoneyDtoSchema,
    toStatement: z.literal('BALANCE_SHEET'),
    toAsOf: IsoDateString,
    retainedEarningsProduced: PresentedMoneyDtoSchema,
    explanation: z.string(),
  }),
  notes: z.array(z.string()),
});

export const BasisComparisonLineDtoSchema = z.object({
  label: z.string(),
  accrual: MoneyString,
  cash: MoneyString,
  difference: MoneyString,
  explanation: z.string(),
});

export const BasisComparisonDtoSchema = z.object({
  header: StatementHeaderDtoSchema,
  periodStart: z.string(),
  periodEnd: z.string(),
  accrualStatement: IncomeStatementDtoSchema,
  cashStatement: IncomeStatementDtoSchema,
  lines: z.array(BasisComparisonLineDtoSchema),
  netIncomeDifference: MoneyString,
  reconciliation: z.array(BasisComparisonLineDtoSchema),
  adjustments: BasisAdjustmentSummaryDtoSchema,
  notes: z.array(z.string()),
});

export const FinancialStatementsDtoSchema = z.object({
  incomeStatement: IncomeStatementDtoSchema,
  statementOfRetainedEarnings: StatementOfRetainedEarningsDtoSchema,
  balanceSheet: BalanceSheetDtoSchema,
  tieOuts: z.object({
    netIncome: StatementTieOutDtoSchema,
    equityMovement: StatementTieOutDtoSchema,
    cash: StatementTieOutDtoSchema,
    balanceSheet: StatementTieOutDtoSchema,
    allAgree: z.boolean(),
  }),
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
  totalLiabilities: MoneyString,
  totalEquity: MoneyString,
  totalNetWorth: MoneyString,
  positionTiesOut: z.boolean(),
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
  // FR-70 — same reasoning as VendorDtoSchema above.
  paymentTermDays: z.number().int(),
  creditLimit: MoneyString.nullable(),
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

/**
 * Something that happened alongside a write that SUCCEEDED (FR-70).
 *
 * Never an error: the record exists, there is nothing to retry. The error
 * contract is for requests that failed, and putting a warning through it
 * would send a caller down a failure branch for an invoice that was created.
 */
export const PostingWarningDtoSchema = z.object({
  code: z.literal('CREDIT_LIMIT_EXCEEDED'),
  message: z.string(),
  details: z.record(z.string()),
});

/**
 * The 201 body for invoice creation.
 *
 * An envelope rather than the invoice itself, so the payload cannot be
 * reached without stepping over `warnings`. No 2xx response can be made
 * impossible to ignore — 2xx means success, and this succeeded — but a
 * caller that expects the invoice at the top level gets `undefined` at its
 * first field access instead of silently dropping a warning.
 *
 * `warnings` is ALWAYS present, `[]` when there is nothing to say.
 */
export const CreateInvoiceResultDtoSchema = z.object({
  invoice: InvoiceWithDetailsDtoSchema,
  warnings: z.array(PostingWarningDtoSchema),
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
  // FR-80 parity, FR-70 terms and limit. This object is a SERIALISER: a
  // field the DTO maps and this schema omits is silently stripped from
  // every response — see JournalEntryDtoSchema's header for the time that
  // actually happened.
  companyName: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  address: z.string().nullable(),
  logoUrl: z.string().nullable(),
  notes: z.string().nullable(),
  paymentTermDays: z.number().int(),
  creditLimit: MoneyString.nullable(),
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

// ── Company Asset Register (Architecture §13, founder decisions 2026-07-27),
//    with depreciation (M12, FR-112…FR-116) and intangibles (M13, FR-120…FR-123) ──

export const AssetDtoSchema = z.object({
  id: UuidString,
  assetNumber: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  assetClass: z.nativeEnum(AssetClass),
  categoryId: UuidString,
  categoryName: z.string(),
  status: z.nativeEnum(AssetStatus),
  inUse: z.boolean(),
  purchaseDate: IsoDateString,
  inServiceDate: IsoDateString,
  cost: MoneyString,
  salvageValue: MoneyString,
  usefulLifeMonths: z.number().int(),
  legalLifeMonths: z.number().int().nullable(),
  depreciationMethod: z.nativeEnum(DepreciationMethod),
  // A COUNT of units, not money — carried at 4dp, so deliberately NOT
  // MoneyString, whose fixed-2dp regex would reject `1200.5000`.
  totalExpectedUnits: z.string().nullable(),
  assetAccountId: UuidString,
  accumulatedAccountId: UuidString,
  expenseAccountId: UuidString,
  notes: z.string().nullable(),
  acquisitionJournalEntryId: UuidString,
  createdByFounderId: UuidString,
  disposalJournalEntryId: UuidString.nullable(),
  disposalProceeds: MoneyString.nullable(),
  disposalDate: IsoDateString.nullable(),
  disposedAt: IsoDateString.nullable(),
  disposedByFounderId: UuidString.nullable(),
  archivedAt: IsoDateString.nullable(),
  createdAt: IsoDateString,
});

/** FR-112: "Default useful lives per category, editable." */
export const AssetCategoryDtoSchema = z.object({
  id: UuidString,
  name: z.string(),
  assetClass: z.nativeEnum(AssetClass),
  defaultUsefulLifeMonths: z.number().int(),
  defaultDepreciationMethod: z.nativeEnum(DepreciationMethod),
  archivedAt: IsoDateString.nullable(),
});

/** One period of the plan (FR-113). */
export const DepreciationScheduleRowDtoSchema = z.object({
  id: UuidString,
  periodNumber: z.number().int(),
  periodStart: IsoDateString,
  periodEnd: IsoDateString,
  openingBookValue: MoneyString,
  depreciationAmount: MoneyString,
  accumulatedDepreciation: MoneyString,
  closingBookValue: MoneyString,
  unitsThisPeriod: z.string().nullable(),
  governingLife: z.nativeEnum(GoverningLife),
  status: z.nativeEnum(AdjustmentStatus),
  journalEntryId: UuidString.nullable(),
  postedAt: IsoDateString.nullable(),
});

/** TR-DEP-02 / FR-121 — which life governed the term, and the sentence
 * saying why. Generated on the server, next to the arithmetic it explains. */
export const DepreciationTermDtoSchema = z.object({
  months: z.number().int(),
  governedBy: z.nativeEnum(GoverningLife),
  usefulLifeMonths: z.number().int(),
  legalLifeMonths: z.number().int().nullable(),
  explanation: z.string(),
});

export const AssetScheduleDtoSchema = z.object({
  asset: AssetDtoSchema,
  schedule: z.array(DepreciationScheduleRowDtoSchema),
  term: DepreciationTermDtoSchema,
});

/** FR-114. Three outcomes, never merged: a period that depreciates nothing
 * is not a failure, and a period a locked fiscal period refused is not a
 * success. */
export const PostDepreciationResultDtoSchema = z.object({
  posted: z.array(
    z.object({
      scheduleId: UuidString,
      assetId: UuidString,
      assetNumber: z.string(),
      assetName: z.string(),
      periodNumber: z.number().int(),
      periodEnd: IsoDateString,
      amount: MoneyString,
      entryId: UuidString,
      referenceNumber: z.string(),
      completedAsset: z.boolean(),
    }),
  ),
  skipped: z.array(
    z.object({
      scheduleId: UuidString,
      assetId: UuidString,
      assetName: z.string(),
      periodNumber: z.number().int(),
      periodEnd: IsoDateString,
      reason: z.string(),
    }),
  ),
  failed: z.array(
    z.object({
      scheduleId: UuidString,
      assetId: UuidString,
      assetName: z.string(),
      periodNumber: z.number().int(),
      periodEnd: IsoDateString,
      message: z.string(),
    }),
  ),
  remaining: z.number().int(),
});

/** FR-115 / TR-DEP-03. `gainLoss` carries its sign — a loss is negative —
 * so `MoneyString`'s optional leading minus is doing real work here. */
export const DisposalPreviewDtoSchema = z.object({
  assetId: UuidString,
  cost: MoneyString,
  accumulatedDepreciation: MoneyString,
  netBookValue: MoneyString,
  proceeds: MoneyString,
  gainLoss: MoneyString,
  outcome: z.enum(['GAIN', 'LOSS', 'NEITHER']),
  lines: z.array(
    z.object({
      label: z.string(),
      side: z.enum(['DEBIT', 'CREDIT']),
      amount: MoneyString,
    }),
  ),
  reasoning: z.array(z.string()),
});

const AssetScheduleFiguresDtoSchema = z.object({
  cost: MoneyString,
  additions: MoneyString,
  disposals: MoneyString,
  depreciationForPeriod: MoneyString,
  accumulatedDepreciation: MoneyString,
  netBookValue: MoneyString,
});

/** FR-116 (fixed assets) and FR-123 (intangibles) — one report and one
 * shape, discriminated by `assetClass`, because FR-123 says "mirroring
 * FR-116" and two hand-maintained mirrors drift. */
export const AssetScheduleReportDtoSchema = z.object({
  asOf: IsoDateString,
  assetClass: z.nativeEnum(AssetClass),
  title: z.string(),
  categories: z.array(
    AssetScheduleFiguresDtoSchema.extend({
      categoryId: UuidString,
      categoryName: z.string(),
      assets: z.array(
        AssetScheduleFiguresDtoSchema.extend({
          assetId: UuidString,
          assetNumber: z.string(),
          name: z.string(),
          method: z.nativeEnum(DepreciationMethod),
        }),
      ),
    }),
  ),
  totals: AssetScheduleFiguresDtoSchema,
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

// ── Exports: the Accountant Pack (FR-203) and the data export (FR-204) ──
//
// A pack document is `headers` + `rows`, not a serialized CSV string:
// serialization belongs to whatever writes the file (a browser today, an
// archive step later), and shipping the assembled table keeps exactly one
// CSV-escaping implementation in the product.

const PackDocumentDtoSchema = z.object({
  id: z.string(),
  title: z.string(),
  filename: z.string(),
  coverage: z.string(),
  headers: z.array(z.string()),
  rows: z.array(z.array(z.string())),
});

const PackMemberDtoSchema = z.object({
  id: z.string(),
  title: z.string(),
  // ABSENT is a decision about this build; UNAVAILABLE is a fault right
  // now. Collapsing them would let a real outage read as a documented
  // limitation, which is the one thing FR-203's clause is guarding against.
  status: z.enum(['INCLUDED', 'ABSENT', 'UNAVAILABLE']),
  filename: z.string().nullable(),
  rowCount: z.number().int().nullable(),
  coverage: z.string().nullable(),
  reason: z.string().nullable(),
  caveats: z.array(z.string()),
});

export const AccountantPackDtoSchema = z.object({
  manifest: z.object({
    packVersion: z.number().int(),
    generatedAt: IsoDateString,
    periodStart: IsoDateString,
    periodEnd: IsoDateString,
    basis: z.string(),
    basisNote: z.string(),
    members: z.array(PackMemberDtoSchema),
    tieOuts: z.array(z.object({ label: z.string(), agrees: z.boolean(), verdict: z.string() })),
    complete: z.boolean(),
    completenessStatement: z.string(),
  }),
  documents: z.array(PackDocumentDtoSchema),
});

export const DataExportDtoSchema = z.object({
  format: z.object({
    name: z.string(),
    version: z.number().int(),
    description: z.string(),
    valueEncoding: z.string(),
    tableOrder: z.array(z.string()),
    tableOrderNote: z.string(),
    excludedTables: z.record(z.string()),
    redactedColumns: z.record(z.string()),
    redactionNote: z.string(),
  }),
  generatedAt: IsoDateString,
  rowCounts: z.record(z.number().int()),
  // Deliberately unconstrained: these are the stored rows of every table,
  // and a schema that enumerated their columns would be a third copy of
  // the Prisma schema, guaranteed to fall behind a migration and to strip
  // the new column silently when it did.
  tables: z.record(z.array(z.record(z.unknown()))),
});

/** Standard cursor-paginated envelope (api-contracts/common.ts). */
export function paginatedSchema<T extends z.ZodTypeAny>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}

export const PaginationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().optional(),
});

// ── CSV import (FR-200, PRD §33) ────────────────────────────────────────

const ImportKindSchema = z.enum([
  'CHART_OF_ACCOUNTS',
  'CLIENTS',
  'VENDORS',
  'OPENING_BALANCES',
  'TRANSACTIONS',
]);

const ImportColumnDtoSchema = z.object({
  field: z.string(),
  label: z.string(),
  required: z.boolean(),
});

/** `null` means "this column is not in the file", which is a real answer
 * and different from the field being absent — an optional column the user
 * deliberately left unmapped. */
const ImportMappingDtoSchema = z.record(z.string().nullable());

export const ImportCatalogDtoSchema = z.object({
  kinds: z.array(
    z.object({
      kind: ImportKindSchema,
      label: z.string(),
      description: z.string(),
      columns: z.array(ImportColumnDtoSchema),
    }),
  ),
  /** FR-200 names a kind this build cannot import. It is sent with its
   * reason rather than left out, so the screen can say why. */
  unsupported: z.array(z.object({ kind: z.string(), reason: z.string() })),
});

export const ImportMappingPreviewDtoSchema = z.object({
  kind: ImportKindSchema,
  fileHeaders: z.array(z.string()),
  columns: z.array(ImportColumnDtoSchema),
  detected: ImportMappingDtoSchema,
  unmatchedRequired: z.array(z.string()),
  unusedHeaders: z.array(z.string()),
  sampleRows: z.array(z.record(z.string())),
  rowCount: z.number().int().nonnegative(),
});

const ImportIssueDtoSchema = z.object({
  rowNumber: z.number().int(),
  severity: z.enum(['ERROR', 'WARNING']),
  field: z.string().nullable(),
  message: z.string(),
});

const ImportPlannedRowDtoSchema = z.object({
  rowNumber: z.number().int(),
  action: z.enum(['CREATE', 'SKIP']),
  summary: z.string(),
  values: z.record(z.string()),
});

export const ImportPlanDtoSchema = z.object({
  kind: ImportKindSchema,
  contentHash: z.string(),
  fileName: z.string(),
  mapping: ImportMappingDtoSchema,
  rowCount: z.number().int().nonnegative(),
  rows: z.array(ImportPlannedRowDtoSchema),
  issues: z.array(ImportIssueDtoSchema),
  errorCount: z.number().int().nonnegative(),
  warningCount: z.number().int().nonnegative(),
  blocked: z.boolean(),
  verdict: z.string(),
});

export const ImportResultDtoSchema = ImportPlanDtoSchema.extend({
  importRunId: UuidString,
  createdCount: z.number().int().nonnegative(),
  journalEntryIds: z.array(UuidString),
});

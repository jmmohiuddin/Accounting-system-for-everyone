import type { AssetCategoryListFilters, AssetListFilters } from '@/api/endpoints/asset-register.js';
import type { AuditEventListFilters } from '@/api/endpoints/audit-events.js';
import type { DealListFilter } from '@/api/endpoints/deals.js';
import type { JournalListFilters } from '@/api/endpoints/journal.js';
import type { OfficeExpenseListFilter } from '@/api/endpoints/office-expenses.js';
import type { MoneyDepositListFilter } from '@/api/endpoints/money-deposits.js';
import type { BudgetListFilter } from '@/api/endpoints/budgets.js';
import type { DocumentListFilter } from '@/api/endpoints/documents.js';
import type { SubscriptionListFilters } from '@/api/endpoints/subscriptions.js';
import type { TimelineFilters } from '@/api/endpoints/timeline.js';

/**
 * One query-key factory, used by every hook AND by realtime invalidation
 * (src/query/invalidation.ts) — the single place that knows how a domain's
 * cache entries are keyed, so a hook and an invalidation call can never
 * drift out of sync with each other.
 */
export const queryKeys = {
  founders: {
    all: ['founders'] as const,
    detail: (id: string) => ['founders', id] as const,
    profile: (id: string) => ['founders', id, 'profile'] as const,
  },
  moneyAccounts: {
    list: (includeArchived = false) => ['money-accounts', { includeArchived }] as const,
    detail: (id: string) => ['money-accounts', id] as const,
  },
  accounts: {
    list: (type?: string) => ['accounts', { type }] as const,
    detail: (code: string) => ['accounts', code] as const,
  },
  journal: {
    list: (filters: JournalListFilters = {}) => ['journal', filters] as const,
    detail: (id: string) => ['journal', id] as const,
    byReference: (referenceNumber: string) => ['journal', 'by-reference', referenceNumber] as const,
  },
  /** Keyed separately from `journal` so a ledger-wide invalidation after
   * a posting refetches the entry AND its confirmation, while a plain
   * entry read never drags the confirmation's extra balance queries
   * along with it. */
  entryExplanation: {
    detail: (id: string) => ['entry-explanation', id] as const,
  },
  timeline: {
    list: (filters: TimelineFilters = {}) => ['timeline', filters] as const,
  },
  reports: {
    /** Keyed by as-at date AND scope: an adjusted trial balance and an
     * unadjusted one at the same date are two different reports, and
     * caching them under one key would serve the wrong one. */
    trialBalance: (asOf?: string, scope?: string) =>
      ['reports', 'trial-balance', { asOf, scope }] as const,
    balanceSheet: (asOf: string, comparativeAsOf?: string) =>
      ['reports', 'balance-sheet', { asOf, comparativeAsOf }] as const,
    incomeStatement: (params: Record<string, string | undefined>) =>
      ['reports', 'income-statement', params] as const,
    retainedEarnings: (params: Record<string, string | undefined>) =>
      ['reports', 'retained-earnings', params] as const,
    /** FR-154. Keyed by the period alone and NOT by which presentation is on
     * screen: both come back in one response, so switching between them is a
     * render, not a fetch — and caching them apart would let a reader compare
     * two presentations computed at two different moments. */
    cashFlow: (params: Record<string, string | undefined>) =>
      ['reports', 'cash-flow', params] as const,
    financialStatements: (params: Record<string, string | undefined>) =>
      ['reports', 'financial-statements', params] as const,
    founderEquity: (founderId: string) => ['reports', 'founder-equity', founderId] as const,
    profitAndLoss: (startDate: string, endDate: string) =>
      ['reports', 'profit-and-loss', startDate, endDate] as const,
    vatSummary: (startDate: string, endDate: string) =>
      ['reports', 'vat-summary', startDate, endDate] as const,
    /** Keyed by account AND period: a ledger's opening balance, every
     * running balance and its closing balance are all functions of the
     * period, so two periods of one account are two different reports. */
    accountLedger: (accountId: string, params: Record<string, string | undefined>) =>
      ['reports', 'ledger', accountId, params] as const,
    generalLedger: (params: Record<string, string | boolean | undefined>) =>
      ['reports', 'general-ledger', params] as const,
  },
  financial: {
    moneySnapshot: ['financial', 'money-snapshot'] as const,
    runway: (trailingMonths?: number) => ['financial', 'runway', { trailingMonths }] as const,
  },
  dashboard: ['dashboard'] as const,
  tags: {
    list: (includeArchived = false) => ['tags', { includeArchived }] as const,
    detail: (id: string) => ['tags', id] as const,
    forEntity: (entityType: string, entityId: string) =>
      ['tags', 'entity', entityType, entityId] as const,
  },
  auditEvents: {
    list: (filters: AuditEventListFilters = {}) => ['audit-events', filters] as const,
    detail: (id: string) => ['audit-events', id] as const,
    trace: (entityType: string, entityId: string) =>
      ['audit-events', 'trace', entityType, entityId] as const,
  },
  reconciliation: {
    listForMoneyAccount: (moneyAccountId: string) =>
      ['reconciliation', 'list', moneyAccountId] as const,
    workspace: (statementImportId: string) =>
      ['reconciliation', 'workspace', statementImportId] as const,
    report: (statementImportId: string) => ['reconciliation', 'report', statementImportId] as const,
  },
  clientDue: {
    clients: (includeArchived?: boolean) =>
      ['client-due', 'clients', includeArchived ?? false] as const,
    client: (id: string) => ['client-due', 'clients', id] as const,
    search: (q: string) => ['client-due', 'clients', 'search', q] as const,
    activity: (clientId: string) => ['client-due', 'clients', clientId, 'activity'] as const,
    invoices: (filter: { clientId?: string; dealId?: string; includeArchived?: boolean } = {}) =>
      ['client-due', 'invoices', filter] as const,
    invoice: (id: string) => ['client-due', 'invoices', id] as const,
    report: () => ['client-due', 'report'] as const,
  },
  vendorDue: {
    vendors: (includeArchived?: boolean) =>
      ['vendor-due', 'vendors', includeArchived ?? false] as const,
    vendor: (id: string) => ['vendor-due', 'vendors', id] as const,
    bills: (filter: { vendorId?: string; includeArchived?: boolean } = {}) =>
      ['vendor-due', 'bills', filter] as const,
    bill: (id: string) => ['vendor-due', 'bills', id] as const,
    report: () => ['vendor-due', 'report'] as const,
  },
  assetRegister: {
    assets: (filter: AssetListFilters = {}) => ['asset-register', 'assets', filter] as const,
    asset: (id: string) => ['asset-register', 'assets', id] as const,
    categories: (filter: AssetCategoryListFilters = {}) =>
      ['asset-register', 'categories', filter] as const,
    schedule: (assetId: string) => ['asset-register', 'schedule', assetId] as const,
    /** FR-115. Keyed by the PROCEEDS as well as the asset, because the
     * preview is a function of both — one key across amounts would show
     * the gain computed for the last figure typed. */
    disposalPreview: (assetId: string, proceeds: string) =>
      ['asset-register', 'disposal-preview', assetId, proceeds] as const,
    scheduleReport: (filter: { asOf?: string; from?: string; assetClass?: string } = {}) =>
      ['asset-register', 'schedule-report', filter] as const,
  },
  subscriptions: {
    list: (filter: SubscriptionListFilters = {}) => ['subscriptions', 'list', filter] as const,
    detail: (id: string) => ['subscriptions', 'detail', id] as const,
  },
  deals: {
    list: (filter: DealListFilter = {}) => ['deals', 'list', filter] as const,
    detail: (id: string) => ['deals', 'detail', id] as const,
  },
  officeExpenses: {
    list: (filter: OfficeExpenseListFilter = {}) => ['office-expenses', 'list', filter] as const,
    detail: (id: string) => ['office-expenses', 'detail', id] as const,
  },
  moneyDeposits: {
    list: (filter: MoneyDepositListFilter = {}) => ['money-deposits', 'list', filter] as const,
    detail: (id: string) => ['money-deposits', 'detail', id] as const,
  },
  budgets: {
    list: (filter: BudgetListFilter = {}) => ['budgets', 'list', filter] as const,
    detail: (id: string) => ['budgets', 'detail', id] as const,
  },
  documents: {
    list: (filter: DocumentListFilter) => ['documents', 'list', filter] as const,
    detail: (id: string) => ['documents', 'detail', id] as const,
  },
  exports: {
    /** Keyed by period: the pack's every document is a function of it. */
    accountantPack: (params: Record<string, string | undefined>) =>
      ['exports', 'accountant-pack', params] as const,
    /** Unparameterised — a partial data export is not a data export. */
    data: ['exports', 'data'] as const,
  },
};

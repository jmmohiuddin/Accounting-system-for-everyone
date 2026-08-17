/**
 * The API SDK — the only way this app talks to the backend. Every typed
 * function here is built on `request()` (http.ts); no React component may
 * call `fetch()` or construct a URL directly (Phase 1E platform rule).
 */

export { ApiError, isAuthenticationError } from './errors.js';
export { configureAuth, getAuthHooks, request, buildQueryString, type AuthHooks } from './http.js';
export { apiUpload } from './upload.js';
export type { CursorPaginationParams, PaginatedResponseDto } from './pagination.js';

export * as authApi from './endpoints/auth.js';
export * as foundersApi from './endpoints/founders.js';
export * as moneyAccountsApi from './endpoints/money-accounts.js';
export * as accountsApi from './endpoints/accounts.js';
export * as journalApi from './endpoints/journal.js';
export * as entryExplanationApi from './endpoints/entry-explanation.js';
export * as timelineApi from './endpoints/timeline.js';
export * as reportsApi from './endpoints/reports.js';
export * as ratiosApi from './endpoints/ratios.js';
export * as exportsApi from './endpoints/exports.js';
export * as importsApi from './endpoints/imports.js';
export * as financialApi from './endpoints/financial.js';
export * as dashboardApi from './endpoints/dashboard.js';
export * as policiesApi from './endpoints/policies.js';
export * as tagsApi from './endpoints/tags.js';
export * as reconciliationApi from './endpoints/reconciliation.js';
export * as auditEventsApi from './endpoints/audit-events.js';
export * as clientDueApi from './endpoints/client-due.js';
export * as vendorDueApi from './endpoints/vendor-due.js';
export * as assetRegisterApi from './endpoints/asset-register.js';
export * as subscriptionsApi from './endpoints/subscriptions.js';
export * as dealsApi from './endpoints/deals.js';
export * as officeExpensesApi from './endpoints/office-expenses.js';
export * as moneyDepositsApi from './endpoints/money-deposits.js';
export * as budgetsApi from './endpoints/budgets.js';
export * as documentsApi from './endpoints/documents.js';
export * as closeApi from './endpoints/close.js';
export * as adjustmentsApi from './endpoints/adjustments.js';
export * as loansApi from './endpoints/loans.js';
export * as paymentCalendarApi from './endpoints/payment-calendar.js';
export * as alertsApi from './endpoints/alerts.js';

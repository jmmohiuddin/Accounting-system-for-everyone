/**
 * Shared TypeScript contracts between apps/api and apps/web (and, later,
 * the Android client's TS-based tooling if any). Types only — no business
 * logic, no Prisma dependency, no framework dependency. Every DTO shape
 * an API response can have is defined exactly once here; apps/api's
 * `api-contracts/` re-exports these for its mapper functions, and
 * apps/web's SDK imports them directly. Never duplicate a shape by hand
 * on either side — extend it here first.
 */

export * from './common.js';
export * from './enums.js';
export * from './events.js';
export * from './dto/founder.js';
export * from './dto/money-account.js';
export * from './dto/account.js';
export * from './dto/journal.js';
export * from './dto/timeline.js';
export * from './dto/report.js';
export * from './dto/cash-flow.js';
export * from './dto/ratio.js';
export * from './dto/ledger.js';
export * from './dto/export.js';
export * from './dto/import.js';
export * from './dto/financial-calculation.js';
export * from './dto/auth.js';
export * from './dto/dashboard.js';
export * from './dto/attention.js';
export * from './dto/policy.js';
export * from './dto/tag.js';
export * from './dto/audit-event.js';
export * from './dto/reconciliation.js';
export * from './dto/due-tracking.js';
export * from './dto/client-due.js';
export * from './dto/vendor-due.js';
export * from './dto/asset-register.js';
export * from './dto/subscriptions.js';
export * from './dto/deal.js';
export * from './dto/office-expense.js';
export * from './dto/money-deposit.js';
export * from './dto/budget.js';
export * from './dto/document.js';
export * from './dto/entry-explanation.js';

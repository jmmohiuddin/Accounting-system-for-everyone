import type { JournalEntryType } from '@nfos/shared';
import type { BadgeProps } from '@/components/ui/badge.js';

/** Every entry type the ledger can produce (Architecture §7's full type
 * list) — the single source of truth for "all types," reused by any
 * filter that offers every type as an option. */
export const ALL_ENTRY_TYPES: JournalEntryType[] = [
  'REVENUE',
  'EXPENSE',
  'CAPITAL_CONTRIBUTION',
  'CAPITAL_RETURN',
  'PROFIT_WITHDRAWAL',
  'FORMAL_EQUITY_ADJUSTMENT',
  'TRANSFER',
  'ASSET_CONVERSION',
  'ASSET_DISPOSAL',
  'FOUNDER_LOAN',
  'FOUNDER_LOAN_REPAYMENT',
  'OPENING_BALANCE',
  'REVERSAL',
  'MANUAL_JOURNAL',
];

/** Entry types the API suppresses from the default Timeline feed
 * (Architecture TL-08) — offering one as a Timeline type-filter option
 * would promise results that can never come back. Still fully queryable
 * directly via the Journal Workspace.
 *
 * DELIBERATELY EMPTY, not forgotten, and it must stay in step with
 * `SUPPRESSED_FROM_TIMELINE` in the API's timeline.service.ts — the filter
 * offers what the feed can return, so the two sets are one decision made
 * in two places. Its only members were the 50/50 profit sweep's
 * PROFIT_ALLOCATION and LOSS_ALLOCATION, and that sweep is retired. */
const TIMELINE_SUPPRESSED_TYPES = new Set<JournalEntryType>();

export const TIMELINE_FILTERABLE_ENTRY_TYPES: JournalEntryType[] = ALL_ENTRY_TYPES.filter(
  (type) => !TIMELINE_SUPPRESSED_TYPES.has(type),
);

/** Plain-language label for every entry type the ledger can produce
 * (Architecture §7's full type list) — no accounting jargon on screen. */
const ENTRY_TYPE_LABELS: Record<JournalEntryType, string> = {
  REVENUE: 'Income',
  EXPENSE: 'Expense',
  CAPITAL_CONTRIBUTION: 'Capital Investment',
  CAPITAL_RETURN: 'Capital Return',
  PROFIT_WITHDRAWAL: 'Profit Withdrawal',
  FORMAL_EQUITY_ADJUSTMENT: 'Formal Equity Adjustment',
  TRANSFER: 'Transfer',
  ASSET_CONVERSION: 'Asset Conversion',
  ASSET_DISPOSAL: 'Asset Disposal',
  FOUNDER_LOAN: 'Founder Loan',
  FOUNDER_LOAN_REPAYMENT: 'Founder Loan Repayment',
  OPENING_BALANCE: 'Opening Balance',
  REVERSAL: 'Reversal',
  MANUAL_JOURNAL: 'Manual Entry',
};

export function entryTypeLabel(type: JournalEntryType): string {
  return ENTRY_TYPE_LABELS[type];
}

const ENTRY_TYPE_BADGE_VARIANT: Record<JournalEntryType, NonNullable<BadgeProps['variant']>> = {
  REVENUE: 'success',
  EXPENSE: 'secondary',
  CAPITAL_CONTRIBUTION: 'success',
  CAPITAL_RETURN: 'secondary',
  PROFIT_WITHDRAWAL: 'secondary',
  FORMAL_EQUITY_ADJUSTMENT: 'warning',
  TRANSFER: 'outline',
  ASSET_CONVERSION: 'secondary',
  ASSET_DISPOSAL: 'secondary',
  FOUNDER_LOAN: 'warning',
  FOUNDER_LOAN_REPAYMENT: 'outline',
  OPENING_BALANCE: 'outline',
  REVERSAL: 'destructive',
  // `warning`, matching FORMAL_EQUITY_ADJUSTMENT: both are entries a person
  // composed by hand rather than ones an engine produced from a fixed
  // shape, and that is the thing worth noticing while scanning a list.
  MANUAL_JOURNAL: 'warning',
};

export function entryTypeBadgeVariant(type: JournalEntryType): NonNullable<BadgeProps['variant']> {
  return ENTRY_TYPE_BADGE_VARIANT[type];
}

/** Every entry type the New Entry picker can actually post (Phase 1A's
 * core-ledger scope) — a strict subset of the full `JournalEntryType`
 * union above, which also contains types only ever produced by the
 * backend itself (sweeps, reversals, opening balance). ASSET_CONVERSION
 * and ASSET_DISPOSAL are deliberately absent here even though founders
 * can trigger both — as of Company Asset Register (Architecture §13,
 * founder decision 2026-07-27) they're only ever produced atomically
 * through the Asset Register's own Acquire/Dispose actions, never this
 * generic picker, so the ledger and register can never diverge.
 * `subscription-payment` was removed the same way 2026-07-30 — as of the
 * Subscriptions & Renewals Register (Architecture §15), a renewal is
 * only ever produced atomically through the register's own "Mark as
 * Renewed" action (SubscriptionService.markRenewed), never this picker. */
export const POSTABLE_ENTRY_TYPES = [
  'expense',
  'income',
  'transfer',
  'capital-investment',
  'capital-return',
  'profit-withdrawal',
  'vendor-payment',
  'client-payment',
] as const;
export type PostableEntryType = (typeof POSTABLE_ENTRY_TYPES)[number];

export const POSTABLE_ENTRY_TYPE_LABELS: Record<PostableEntryType, string> = {
  expense: 'Expense',
  income: 'Income',
  transfer: 'Transfer',
  'capital-investment': 'Capital Investment',
  'capital-return': 'Capital Return',
  'profit-withdrawal': 'Profit Withdrawal',
  'vendor-payment': 'Vendor Payment',
  'client-payment': 'Client Payment',
};

export const POSTABLE_ENTRY_TYPE_DESCRIPTIONS: Record<PostableEntryType, string> = {
  expense: 'Money leaving a Money Location for a business cost.',
  income: 'Money arriving in a Money Location as revenue.',
  transfer: 'Move money between two of your own Money Locations.',
  'capital-investment': 'A founder puts personal money into the company.',
  'capital-return': "Return a founder's invested capital (capped by policy).",
  'profit-withdrawal': "Pay out a founder's share of profit.",
  'vendor-payment': 'A one-off payment to a named vendor.',
  'client-payment': 'A payment received from a named client.',
};

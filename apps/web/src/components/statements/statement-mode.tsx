/**
 * The Simple ↔ Accounting seam, from the statements' side only.
 *
 * The mode SYSTEM (the switch itself, the per-user preference, persistence,
 * navigation labelling) is being built separately in `src/mode/**` and this
 * file deliberately does not import from it — it may not exist yet, and the
 * dependency must run one way when it does.
 *
 * What the statements need from a mode system is narrow, and it is exactly
 * these three things:
 *
 *   1. `mode`             — which vocabulary to speak.
 *   2. `labelFor(concept)`— the label for one concept in that vocabulary.
 *   3. `showAccountCodes` — whether an account code may appear (§2.1: never
 *                           in Simple mode).
 *
 * Nothing else. In particular the mode NEVER reaches a figure: D4/M-02/
 * RS-08 are explicit that both modes show the same numbers, computed the
 * same way, and a mode that could change an amount would be a lie rather
 * than a simplification. Every `display` string on these screens comes from
 * the API and is identical in both modes.
 *
 * ── Wiring this up ──────────────────────────────────────────────────────
 *
 * The mode system renders `<StatementModeProvider>` above the routes with
 * its own resolved mode:
 *
 *     <StatementModeProvider mode={currentMode}>
 *       <AppRoutes />
 *     </StatementModeProvider>
 *
 * Until it does, `useStatementMode()` returns the Simple default, which is
 * the correct default: Simple is what an owner gets, and a statement that
 * accidentally spoke Accounting to an owner would break V-01 on a screen
 * they read every month.
 *
 * The provider may also pass `labelOverrides` if the mode system ends up
 * owning the terminology dictionary; without it the local dictionary below
 * (Document 8 §13.2, verbatim) is used.
 */

import { createContext, useContext, useMemo, type ReactNode } from 'react';

export type PresentationMode = 'SIMPLE' | 'ACCOUNTING';

/**
 * The concepts the four statements actually name. Deliberately not the
 * whole of §13.2 — a dictionary entry that no statement renders would be a
 * claim this component cannot keep.
 *
 * `simple` values are the Simple Business Mode column of §13.2; where §13.2
 * has no row, the Simple wording is written to the same rule (plain,
 * specific, no Tier 1 term) and the Accounting wording is the standard
 * statement caption.
 */
export const STATEMENT_TERMS = {
  // Statement titles
  BALANCE_SHEET: { simple: 'What you own & owe', accounting: 'Balance Sheet' },
  INCOME_STATEMENT: { simple: 'What you made', accounting: 'Income Statement' },
  RETAINED_EARNINGS: {
    simple: 'Profit kept in the business',
    accounting: 'Statement of Retained Earnings',
  },
  TRIAL_BALANCE: { simple: 'Check everything adds up', accounting: 'Trial Balance' },

  // Basis (INV-18 — stated on every statement, in the reader's vocabulary)
  ACCRUAL_BASIS: { simple: 'When the work happened', accounting: 'Accrual basis' },
  CASH_BASIS: { simple: 'When the money moved', accounting: 'Cash basis' },

  // Balance Sheet structure
  ASSETS: { simple: 'What you own', accounting: 'Assets' },
  CURRENT_ASSETS: { simple: 'What you own — due within a year', accounting: 'Current Assets' },
  NON_CURRENT_ASSETS: { simple: 'What you own — longer term', accounting: 'Non-Current Assets' },
  TOTAL_ASSETS: { simple: 'Total — what you own', accounting: 'Total Assets' },
  LIABILITIES: { simple: 'What you owe', accounting: 'Liabilities' },
  CURRENT_LIABILITIES: {
    simple: 'What you owe — due within a year',
    accounting: 'Current Liabilities',
  },
  LONG_TERM_LIABILITIES: {
    simple: 'What you owe — due later',
    accounting: 'Long-Term Liabilities',
  },
  TOTAL_LIABILITIES: { simple: 'Total — what you owe', accounting: 'Total Liabilities' },
  EQUITY: { simple: "What's left — your share", accounting: "Owner's Equity" },
  TOTAL_EQUITY: { simple: "Total — what's left", accounting: "Total Owner's Equity" },
  TOTAL_LIABILITIES_AND_EQUITY: {
    simple: "Total — what you owe plus what's left",
    accounting: "Total Liabilities and Owner's Equity",
  },
  RETAINED_EARNINGS_LINE: {
    simple: 'Profit kept in the business',
    accounting: 'Retained Earnings',
  },

  // Income Statement structure
  REVENUE: { simple: 'Sales', accounting: 'Revenue' },
  SALES_RETURNS: { simple: 'Sales given back', accounting: 'Sales Returns' },
  SALES_DISCOUNTS: { simple: 'Discounts you gave', accounting: 'Sales Discounts' },
  NET_SALES: { simple: 'Sales after returns and discounts', accounting: 'Net Sales' },
  COST_OF_GOODS_SOLD: { simple: 'What your sales cost you', accounting: 'Cost of Goods Sold' },
  GROSS_PROFIT: { simple: 'Left after cost', accounting: 'Gross Profit' },
  GROSS_MARGIN: {
    simple: 'Left after cost, as a share of sales',
    accounting: 'Gross Profit Margin',
  },
  OPERATING_EXPENSES: { simple: 'Running costs', accounting: 'Operating Expenses' },
  OPERATING_INCOME: { simple: 'Profit from trading', accounting: 'Operating Income' },
  OTHER_INCOME: { simple: 'Other money in', accounting: 'Other Income' },
  OTHER_EXPENSES: { simple: 'Other costs', accounting: 'Other Expenses' },
  INCOME_BEFORE_TAX: { simple: 'Profit before tax', accounting: 'Income Before Tax' },
  INCOME_TAX_EXPENSE: { simple: 'Tax on profit', accounting: 'Income Tax Expense' },
  NET_INCOME: { simple: 'Profit for the period', accounting: 'Net Income' },

  // Statement of Retained Earnings structure
  BEGINNING_RETAINED_EARNINGS: {
    simple: 'Profit kept in the business at the start',
    accounting: 'Beginning Retained Earnings',
  },
  DISTRIBUTIONS: {
    simple: 'What you took out for yourself',
    accounting: "Owner's Distributions",
  },
  OTHER_MOVEMENTS: { simple: 'Other changes', accounting: 'Other Movements' },
  ENDING_RETAINED_EARNINGS: {
    simple: 'Profit kept in the business at the end',
    accounting: 'Ending Retained Earnings',
  },

  // Columns
  CHANGE: { simple: 'Change', accounting: 'Change' },
  AMOUNT: { simple: 'Amount', accounting: 'Amount' },
} as const;

export type StatementConcept = keyof typeof STATEMENT_TERMS;

export interface StatementModeValue {
  mode: PresentationMode;
  /**
   * The label for a concept in the current mode. `fallback` is used when
   * the concept is unknown to the dictionary — pass the API's own caption
   * so an unmapped section still renders the backend's wording rather than
   * a blank.
   */
  labelFor: (concept: StatementConcept | (string & {}), fallback?: string) => string;
  /** §2.1: account codes are never visible in Simple mode. */
  showAccountCodes: boolean;
}

const StatementModeContext = createContext<StatementModeValue | null>(null);

function buildValue(
  mode: PresentationMode,
  overrides?: Partial<Record<StatementConcept, string>>,
): StatementModeValue {
  return {
    mode,
    showAccountCodes: mode === 'ACCOUNTING',
    labelFor: (concept, fallback) => {
      const override = overrides?.[concept as StatementConcept];
      if (override) return override;
      const term = STATEMENT_TERMS[concept as StatementConcept];
      if (!term) return fallback ?? String(concept);
      return mode === 'SIMPLE' ? term.simple : term.accounting;
    },
  };
}

/** Simple is the default, per §2.1's reader model — the owner, not the
 * bookkeeper, is who opens a statement unprompted. */
const SIMPLE_DEFAULT = buildValue('SIMPLE');

export function useStatementMode(): StatementModeValue {
  return useContext(StatementModeContext) ?? SIMPLE_DEFAULT;
}

export function StatementModeProvider({
  mode,
  labelOverrides,
  children,
}: {
  mode: PresentationMode;
  labelOverrides?: Partial<Record<StatementConcept, string>>;
  children: ReactNode;
}) {
  const value = useMemo(() => buildValue(mode, labelOverrides), [mode, labelOverrides]);
  return <StatementModeContext.Provider value={value}>{children}</StatementModeContext.Provider>;
}

/**
 * Routes the mode system must keep OUT of Simple-mode navigation (V-01a).
 *
 * "Trial balance", "debit" and "credit" are Tier 1 banned terms in Simple
 * mode (§13.3), and a trial balance without its two columns is not a trial
 * balance. §2.1 resolves this by hiding the surface entirely rather than
 * paraphrasing it, so the screen itself renders in Accounting vocabulary
 * unconditionally and the mode system is responsible for not linking to it
 * from a Simple-mode sidebar.
 *
 * Two consumers act on this list and both import it rather than restating
 * it: `mode/accounting-only-route.tsx` refuses the route itself, and the
 * Reports index leaves the card out of Simple mode (V-01a — a card that
 * lands a Simple reader on Trial Balance / Debit / Credit is the same
 * failure a sidebar link would be). The predicate they share lives with the
 * mode system, as `isAccountingOnlyRoute`, because it has to answer for
 * child routes too; this module owns the list and nothing else.
 */
export const ACCOUNTING_ONLY_STATEMENT_ROUTES: readonly string[] = [
  '/reports/trial-balance',
  // Same §2.1 resolution as the Trial Balance, for the same reason: "general
  // ledger", "debit" and "credit" are all Tier 1, and a general ledger
  // without its two columns is not a general ledger. Hide the surface rather
  // than paraphrase it into something that is no longer the thing.
  '/reports/general-ledger',
];

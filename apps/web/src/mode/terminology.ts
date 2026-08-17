import { type Mode } from './mode-context.js';

/**
 * Document 8 §13.2 — the terminology dictionary, as data.
 *
 * The Simple column is what appears in Simple mode; the Accounting column is
 * what appears in Accounting mode; **both refer to the same thing** (M-03 —
 * no Simple-only data, no Accounting-only data, only two labels for one
 * figure). `never` records the third column of §13.2: wording that is wrong
 * in *both* modes, not just one, and `terminology.test.ts` asserts no entry
 * in this table contradicts its own `never` list.
 *
 * ── What this table is NOT ─────────────────────────────────────────────
 *
 * It is not a string-replacement pass over the product. §13.3 draws a line
 * this file sits on the far side of:
 *
 *   **Tier 1** — the fourteen terms in `tier1-terms.ts` — is a hard ban in
 *   Simple mode with no exceptions. It is enforced mechanically, by a test
 *   that walks the rendered DOM.
 *
 *   **Tier 2** — every row below — is *preferred wording*. "A user who reads
 *   'gross profit' has not been harmed, and forcing an awkward paraphrase in
 *   a context where the standard term is genuinely clearer is worse than
 *   using it." So nothing lints Tier 2, and nothing should: a screen calls
 *   `term()` where the Simple wording reads better, and writes the sentence
 *   it actually means where it does not.
 */
export interface TermEntry {
  /** Wording for Simple Business Mode. */
  simple: string;
  /** Wording for Accounting Mode. */
  accounting: string;
  /** Wording that is wrong in both modes (§13.2 third column). */
  never?: readonly string[];
}

export const TERMINOLOGY = {
  accountsReceivable: {
    simple: 'Money owed to you',
    accounting: 'Accounts receivable',
    never: ['Debtors', 'AR'],
  },
  accountsPayable: {
    simple: 'Money you owe',
    accounting: 'Accounts payable',
    never: ['Creditors', 'AP'],
  },
  chartOfAccounts: { simple: 'Categories', accounting: 'Chart of accounts' },
  assets: { simple: 'What you own', accounting: 'Assets' },
  liabilities: { simple: 'What you owe', accounting: 'Liabilities' },
  equity: {
    simple: "What's left",
    accounting: "Owner's equity",
    never: ['Net worth'],
  },
  retainedEarnings: {
    simple: 'Profit kept in the business',
    accounting: 'Retained earnings',
  },
  drawings: {
    simple: 'Money you took out for yourself',
    accounting: "Owner's drawings",
    never: ['Salary'],
  },
  costOfGoodsSold: {
    simple: 'What your sales cost you',
    accounting: 'Cost of goods sold',
    never: ['COGS'],
  },
  grossProfit: {
    simple: 'Left after cost',
    accounting: 'Gross profit',
    never: ['Margin'],
  },
  operatingExpenses: {
    simple: 'Running costs',
    accounting: 'Operating expenses',
    never: ['Overheads', 'Opex'],
  },
  depreciation: { simple: 'Wear on your equipment', accounting: 'Depreciation' },
  accumulatedDepreciation: {
    simple: 'Written off so far',
    accounting: 'Accumulated depreciation',
  },
  netBookValue: { simple: 'Worth on your books', accounting: 'Net book value' },
  inventory: { simple: 'Stock', accounting: 'Inventory' },
  prepaidExpenses: { simple: 'Money you paid ahead', accounting: 'Prepaid expenses' },
  deferredRevenue: {
    simple: "Money you've been paid for work not done",
    accounting: 'Deferred revenue',
  },
  accruedExpenses: { simple: 'Used but not yet billed', accounting: 'Accrued expenses' },
  periodClose: { simple: 'Closing the month', accounting: 'Period close' },
  recordedEntry: { simple: 'What we recorded', accounting: 'Journal entry' },
  reversal: {
    simple: 'Correction',
    accounting: 'Reversal',
    never: ['Delete', 'Undo'],
  },
  moneyAccounts: {
    simple: 'Where you keep money',
    accounting: 'Money locations',
    never: ['Bank accounts'],
  },
  reconciliation: { simple: 'Bank matching', accounting: 'Reconciliation' },
  mfa: { simple: 'Two-step sign-in', accounting: 'Two-step sign-in (MFA)' },
  accrualBasis: { simple: 'When the work happened', accounting: 'Accrual basis' },
  cashBasis: { simple: 'When the money moved', accounting: 'Cash basis' },
  balanceSheet: { simple: 'What you own & owe', accounting: 'Balance Sheet' },
  incomeStatement: { simple: 'What you made', accounting: 'Profit & Loss' },
  cashFlowStatement: { simple: 'Where your cash went', accounting: 'Cash Flow Statement' },
  retainedEarningsStatement: {
    simple: 'Profit kept in the business',
    accounting: 'Statement of Retained Earnings',
  },
  // Title case matches how every other report in the product is named
  // ("Balance Sheet", "Profit & Loss"); §13.2's own rows are inconsistent
  // about case, and case is not terminology.
  trialBalance: { simple: 'Check everything adds up', accounting: 'Trial Balance' },
  operatingProfit: { simple: 'Profit from trading', accounting: 'Operating profit' },
  netIncome: { simple: 'Profit for the month', accounting: 'Net income' },
  // §13.2's Accounting column offers "Shrinkage / inventory write-down".
  // "Inventory write-down" is the half that says what happened rather than
  // naming a cause, so it is the one used here.
  stockLoss: { simple: 'Stock loss', accounting: 'Inventory write-down' },
  freightIn: { simple: 'Delivery in', accounting: 'Freight-in' },
  fifo: { simple: 'Oldest stock goes first', accounting: 'FIFO' },
  lifo: { simple: 'Newest stock goes first', accounting: 'LIFO' },
  weightedAverageCost: { simple: 'Average what you paid', accounting: 'Weighted average cost' },
  suspenseAccount: {
    simple: 'Where the difference is parked',
    accounting: 'Suspense account',
  },
  openingBalance: { simple: 'Starting balance', accounting: 'Opening balance' },
  closingBalance: { simple: 'Balance at the end', accounting: 'Closing balance' },
  // §13.2 is explicit: **aging**, one spelling, everywhere.
  aging: { simple: 'How overdue', accounting: 'Aging' },
} as const satisfies Record<string, TermEntry>;

/** Every concept key in the dictionary — the argument `term()` accepts. */
export type TermKey = keyof typeof TERMINOLOGY;

export const TERM_KEYS = Object.keys(TERMINOLOGY) as TermKey[];

/**
 * The dictionary row for a concept, widened to `TermEntry`. `as const`
 * narrows each row to its own literal shape — useful at a call site, useless
 * when iterating the table, which is what the terminology tests do.
 */
export function termEntry(key: TermKey): TermEntry {
  return TERMINOLOGY[key];
}

/**
 * The one place a concept key becomes words. Screens call this (or the
 * `useTerm()` hook) instead of hand-rolling `mode === 'SIMPLE' ? … : …`,
 * because a hand-rolled conditional is invisible to review and is where the
 * dictionary silently stops being applied.
 */
export function term(key: TermKey, mode: Mode): string {
  const entry: TermEntry = TERMINOLOGY[key];
  return mode === 'SIMPLE' ? entry.simple : entry.accounting;
}

/**
 * Both labels for one concept, plus the concept key.
 *
 * **V-02 seam.** The Accounting term must stay *available* in Simple mode via
 * the learning layer, on tap — hiding the vocabulary entirely would prevent
 * the user ever learning it, which contradicts G-05. The learning layer (a
 * separate module, `components/learning/`) reads this to build its
 * explanation; nothing here renders a popover, and nothing here writes the
 * Accounting term into the Simple-mode DOM, because V-01b requires the
 * hidden wording to be genuinely absent rather than merely invisible.
 */
export interface TermInfo {
  key: TermKey;
  /** What is rendered right now, in the active mode. */
  text: string;
  simple: string;
  accounting: string;
}

export function termInfo(key: TermKey, mode: Mode): TermInfo {
  const entry: TermEntry = TERMINOLOGY[key];
  return {
    key,
    text: mode === 'SIMPLE' ? entry.simple : entry.accounting,
    simple: entry.simple,
    accounting: entry.accounting,
  };
}

import { Navigate } from 'react-router-dom';

/**
 * ══════════════════════════════════════════════════════════════════════
 *  Profit & Loss — retired to a redirect (W-5).
 * ══════════════════════════════════════════════════════════════════════
 *
 * Two reports answered "what did we earn?" and both were on the Reports
 * index: this one, the Phase 1A `getProfitAndLoss`, and the Income
 * Statement, the AC-158 rebuild whose own service type says it "supersedes
 * it for statement purposes".
 *
 * ── What the two actually disagreed about ──────────────────────────────
 *
 * Not the figures. On the same ledger and period they now produce the same
 * headline numbers, and the arithmetic is worth stating because it is not
 * obvious from reading the two code paths side by side:
 *
 *   • Sales Returns (4910) and Discounts (4900) are REVENUE-typed accounts
 *     whose movements are negative, so the legacy report's `totalRevenue`
 *     already has both deducted — it EQUALS the Income Statement's net
 *     sales, while being captioned "Total Revenue".
 *   • Cost-of-sales accounts are EXPENSE-typed, so the legacy report's
 *     `totalExpense` is cost of sales plus operating expenses. Subtracting
 *     the two together gives exactly what the Income Statement reaches by
 *     subtracting them one at a time: `operatingProfit` ≡ `operatingIncome`.
 *   • `netProfit` ≡ `incomeBeforeTax` ≡ `netIncome`, income tax being a
 *     hard zero in this build.
 *   • Operating vs non-operating placement stopped being a difference when
 *     `getProfitAndLoss` moved onto `incomeStatementClass` during the
 *     `AccountType.OTHER` retirement.
 *
 * So the defect was presentational — and a misstatement all the same: a
 * figure captioned "Total Revenue" that is really net of returns and
 * discounts, two deduction accounts listed as though they were sales, and
 * no gross profit line at all. A reader comparing the two screens would
 * find the same net profit under two different structures with no way to
 * tell which caption was the honest one.
 *
 * ── Why a redirect, and not a second view of one service ───────────────
 *
 * Pointing this page at the Income Statement's data would leave two routes
 * rendering the same figures under two different sets of headings, which is
 * the same drift one level down — and M-05 wants one screen per route in
 * the first place. A redirect keeps every bookmark, every shared link and
 * the Dashboard's "this month" widget working, and lands all of them on the
 * statement of record.
 *
 * ── What was NOT removed ───────────────────────────────────────────────
 *
 * Nothing on the backend. `GET /reports/profit-and-loss`, the service
 * method and the `useProfitAndLoss` hook are all untouched — the Dashboard
 * still uses the hook. That is the remaining half of this finding, and it
 * belongs to whoever owns `dashboard-page.tsx`: its widget should read the
 * Income Statement so that its "Revenue" means what the statement's means.
 * Its figures are not wrong today; its caption carries the same gross-vs-net
 * ambiguity this page did.
 */
export function ProfitAndLossReportPage() {
  return <Navigate to="/reports/income-statement" replace />;
}

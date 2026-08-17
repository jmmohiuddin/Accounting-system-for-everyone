import { Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '@/auth';
import { AppShell } from '@/components/app-shell.js';
import { AccountingOnlyRoute } from '@/mode';
import { AccountantPackPage } from '@/pages/accountant-pack-page.js';
import { AccountDetailPage } from '@/pages/account-detail-page.js';
import { AdjustmentsPage } from '@/pages/adjustments-page.js';
import { ApAgingPage } from '@/pages/ap-aging-page.js';
import { ArAgingPage } from '@/pages/ar-aging-page.js';
import { AssetDepreciationPage } from '@/pages/asset-depreciation-page.js';
import { AssetDetailPage } from '@/pages/asset-detail-page.js';
import { AssetScheduleReportPage } from '@/pages/asset-schedule-report-page.js';
import { AssetsPage } from '@/pages/assets-page.js';
import { AuditTrailPage } from '@/pages/audit-trail-page.js';
import { BalanceSheetPage } from '@/pages/balance-sheet-page.js';
import { BasisComparisonPage } from '@/pages/basis-comparison-page.js';
import { BillDetailPage } from '@/pages/bill-detail-page.js';
import { BillsPage } from '@/pages/bills-page.js';
import { BudgetsPage } from '@/pages/budgets-page.js';
import { BusinessSettingsPage } from '@/pages/business-settings-page.js';
import { CashFlowPage } from '@/pages/cash-flow-page.js';
import { ChartOfAccountsPage } from '@/pages/chart-of-accounts-page.js';
import { ClientDetailPage } from '@/pages/client-detail-page.js';
import { ClientsPage } from '@/pages/clients-page.js';
import { CustomerStatementPage } from '@/pages/customer-statement-page.js';
import { DashboardPage } from '@/pages/dashboard-page.js';
import { DealDetailPage } from '@/pages/deal-detail-page.js';
import { DeferredRevenuePage } from '@/pages/deferred-revenue-page.js';
import { DocumentsPage } from '@/pages/documents-page.js';
import { FounderEquityReportPage } from '@/pages/founder-equity-report-page.js';
import { FounderSettingsPage } from '@/pages/founder-settings-page.js';
import { GeneralLedgerPage } from '@/pages/general-ledger-page.js';
import { GlossaryPage } from '@/pages/glossary-page.js';
import { ImportPage } from '@/pages/import-page.js';
import { IncomeStatementPage } from '@/pages/income-statement-page.js';
import { InvoiceDetailPage } from '@/pages/invoice-detail-page.js';
import { JournalPage } from '@/pages/journal-page.js';
import { InvoicesPage } from '@/pages/invoices-page.js';
import { JournalDetailPage } from '@/pages/journal-detail-page.js';
import { JournalNewEntryPage } from '@/pages/journal-new-entry-page.js';
import { LoanDetailPage } from '@/pages/loan-detail-page.js';
import { LoansPage } from '@/pages/loans-page.js';
import { LoginPage } from '@/pages/login-page.js';
import { MoneyAccountsPage } from '@/pages/money-accounts-page.js';
import { MoneyAccountDetailPage } from '@/pages/money-account-detail-page.js';
import { NotFoundPage } from '@/pages/not-found-page.js';
import { OfficeExpensesPage } from '@/pages/office-expenses-page.js';
import { MoneyDepositsPage } from '@/pages/money-deposits-page.js';
import { PaymentCalendarPage } from '@/pages/payment-calendar-page.js';
import { PeriodClosePage } from '@/pages/period-close-page.js';
import { PrepaidRegisterPage } from '@/pages/prepaid-register-page.js';
import { OpeningBalancesPage } from '@/pages/opening-balances-page.js';
import { ProfitAndLossReportPage } from '@/pages/profit-and-loss-report-page.js';
import { RatiosPage } from '@/pages/ratios-page.js';
import { ReconciliationPage } from '@/pages/reconciliation-page.js';
import { ReconciliationWorkspacePage } from '@/pages/reconciliation-workspace-page.js';
import { ReconciliationReportPage } from '@/pages/reconciliation-report-page.js';
import { ReportsPage } from '@/pages/reports-page.js';
import { RetainedEarningsPage } from '@/pages/retained-earnings-page.js';
import { SubscriptionDetailPage } from '@/pages/subscription-detail-page.js';
import { SubscriptionsPage } from '@/pages/subscriptions-page.js';
import { TagsPage } from '@/pages/tags-page.js';
import { TimelinePage } from '@/pages/timeline-page.js';
import { TrialBalanceReportPage } from '@/pages/trial-balance-report-page.js';
import { UnauthorizedPage } from '@/pages/unauthorized-page.js';
import { VatSummaryReportPage } from '@/pages/vat-summary-report-page.js';
import { VendorDetailPage } from '@/pages/vendor-detail-page.js';
import { VendorStatementPage } from '@/pages/vendor-statement-page.js';
import { VerificationReportPage } from '@/pages/verification-report-page.js';
import { VendorsPage } from '@/pages/vendors-page.js';

/**
 * The full route tree — public (`/login`, `/unauthorized`), protected
 * (everything under `<AppShell>`, gated by `<ProtectedRoute>`), and a
 * catch-all 404.
 *
 * ── Two gates, and they answer different questions ─────────────────────
 *
 * `<ProtectedRoute>` answers *may you*. `<AccountingOnlyRoute>` answers
 * *can this be said to you* — it is presentation, never authorization
 * (M-07: a Viewer in Accounting mode still cannot post, a bookkeeper in
 * Simple mode still can). They are separate elements for that reason, and
 * the mode gate sits inside the auth gate because a signed-out user gets
 * `/login`, not an explanation of a report they cannot see anyway.
 *
 * The mode gate covers exactly the paths in
 * `ACCOUNTING_ONLY_ROUTES`; `accounting-only-route.test.tsx`
 * walks that list against this tree, so a route added to the list and not
 * wrapped here fails rather than shipping ungated.
 */
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/unauthorized" element={<UnauthorizedPage />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route index element={<DashboardPage />} />
          <Route path="journal" element={<JournalPage />} />
          <Route path="journal/new" element={<JournalNewEntryPage />} />
          <Route path="journal/:id" element={<JournalDetailPage />} />
          <Route path="timeline" element={<TimelinePage />} />
          <Route path="settings" element={<FounderSettingsPage />} />
          <Route path="settings/business" element={<BusinessSettingsPage />} />
          <Route path="money-accounts" element={<MoneyAccountsPage />} />
          <Route path="money-accounts/:id" element={<MoneyAccountDetailPage />} />
          <Route path="chart-of-accounts" element={<ChartOfAccountsPage />} />
          <Route path="chart-of-accounts/:code" element={<AccountDetailPage />} />
          <Route path="reports" element={<ReportsPage />} />
          {/* The learning layer's reference page (FR-181). Every term tooltip
              and every first-run explanation deep-links here. */}
          <Route path="glossary" element={<GlossaryPage />} />
          <Route path="tags" element={<TagsPage />} />
          <Route path="audit-trail" element={<AuditTrailPage />} />
          {/* PRD 71. `DocumentList` was embedded on eight detail pages with
              no way to see everything at once -- so the one question a
              founder actually asks ("where is that receipt?") had no screen. */}
          <Route path="documents" element={<DocumentsPage />} />
          <Route path="reconciliation" element={<ReconciliationPage />} />
          <Route path="reconciliation/:id" element={<ReconciliationWorkspacePage />} />
          <Route path="reconciliation/:id/report" element={<ReconciliationReportPage />} />
          <Route path="clients" element={<ClientsPage />} />
          <Route path="clients/:id" element={<ClientDetailPage />} />
          <Route path="clients/:id/statement" element={<CustomerStatementPage />} />
          <Route path="deals/:id" element={<DealDetailPage />} />
          <Route path="invoices" element={<InvoicesPage />} />
          <Route path="invoices/:id" element={<InvoiceDetailPage />} />
          <Route path="receivables/aging" element={<ArAgingPage />} />
          <Route path="office-expenses" element={<OfficeExpensesPage />} />
          <Route path="money-added" element={<MoneyDepositsPage />} />
          <Route path="budgets" element={<BudgetsPage />} />
          <Route path="vendors" element={<VendorsPage />} />
          <Route path="vendors/:id" element={<VendorDetailPage />} />
          <Route path="vendors/:id/statement" element={<VendorStatementPage />} />
          <Route path="bills" element={<BillsPage />} />
          <Route path="bills/:id" element={<BillDetailPage />} />
          <Route path="payables/aging" element={<ApAgingPage />} />
          {/* The forward-looking twin of AP aging: that screen says how late
              what you owe already is, this one says when the next lot falls due
              and whether the money will be there. */}
          <Route path="payment-calendar" element={<PaymentCalendarPage />} />
          <Route path="assets" element={<AssetsPage />} />
          <Route path="assets/:id" element={<AssetDetailPage />} />
          {/* M12. Reached from the asset itself, so it carries no nav entry —
              `asset-detail-page.tsx` already links here by name. */}
          <Route path="assets/:id/depreciation" element={<AssetDepreciationPage />} />
          <Route path="subscriptions" element={<SubscriptionsPage />} />
          <Route path="subscriptions/:id" element={<SubscriptionDetailPage />} />
          {/* ── Period work ────────────────────────────────────────────
              Accounting-mode screens (`navigation.ts` builds no Simple
              link for any of them) that are deliberately NOT wrapped in
              `<AccountingOnlyRoute>`: each refuses in place with its own
              copy, because the generic notice is written for a two-column
              statement and would be the wrong explanation here. The
              wrapper acts on `ACCOUNTING_ONLY_ROUTES`, which is
              the statements module's list of *statements* — these are
              registers and workflows, so central gating would be the
              wrong home for the decision as well as the wrong words. Each
              page carries its own Simple-mode `findTier1Violations` test.
          */}
          <Route path="close" element={<PeriodClosePage />} />
          <Route path="adjustments" element={<AdjustmentsPage />} />
          <Route path="prepaid" element={<PrepaidRegisterPage />} />
          <Route path="deferred-revenue" element={<DeferredRevenuePage />} />
          <Route path="loans" element={<LoansPage />} />
          <Route path="loans/:id" element={<LoanDetailPage />} />
          {/* Opening balances is the migration path — the one place a
              business's entire prior history enters the ledger — and the
              verification report is the first surface that can answer "are
              my books OK?". Both had a tested service and route for some
              time with no way in; neither is Accounting-only, because the
              owner doing the migration and the owner asking whether their
              books are sound are the same person in Simple mode. */}
          <Route path="opening-balances" element={<OpeningBalancesPage />} />
          <Route path="verification" element={<VerificationReportPage />} />
          {/* Accounting-only (PRD §21). In Simple mode this renders the
              §2.4 invitation instead of the report — same URL, so the
              bookmark keeps working and one click of the header switch
              reveals it. */}
          <Route element={<AccountingOnlyRoute />}>
            <Route path="reports/trial-balance" element={<TrialBalanceReportPage />} />
            <Route path="reports/general-ledger" element={<GeneralLedgerPage />} />
            {/* FR-200. Gated for the same reason as the two above it: two of
                the five importable kinds map columns literally called Debit
                and Credit — the words in the user's own spreadsheet — and a
                debit to an expense is not "money in", so there is no honest
                Simple-mode paraphrase. §2.1 says hide the surface rather than
                rename it into something it is no longer.

                The cost is real and recorded: importing clients and vendors
                needs no accounting vocabulary at all, and this puts those
                behind the mode switch too. Splitting the screen — the three
                list-shaped kinds in both modes, the two ledger-shaped ones
                gated — is the better long-term answer and is deliberately
                NOT done here, because it is a screen-shaping decision rather
                than a wiring one. */}
            <Route path="imports" element={<ImportPage />} />
          </Route>
          <Route path="reports/balance-sheet" element={<BalanceSheetPage />} />
          <Route path="reports/income-statement" element={<IncomeStatementPage />} />
          {/* FR-154. Not gated, and for the same reason the basis comparison
              below is not: the direct presentation is the default and is
              written for a non-accountant. The indirect one is the only part
              that needs Accounting mode, and the page gates that switch
              itself rather than making the whole screen accountant-only. */}
          <Route path="reports/cash-flow" element={<CashFlowPage />} />
          {/* FR-116/FR-123. One page with an asset-class filter rather than
              two that would drift apart. Ungated: the columns are an
              accountant's, but the question the page answers — what the
              things you own are still worth — is the owner's. */}
          <Route path="reports/asset-schedule" element={<AssetScheduleReportPage />} />
          {/* Not gated: every sentence is written to survive V-01, because a
              ratio that ships with its reading and its limitation is for the
              owner, not the accountant. */}
          <Route path="reports/ratios" element={<RatiosPage />} />
          <Route path="reports/retained-earnings" element={<RetainedEarningsPage />} />
          <Route path="reports/founder-equity/:founderId" element={<FounderEquityReportPage />} />
          <Route path="reports/profit-and-loss" element={<ProfitAndLossReportPage />} />
          <Route path="reports/vat-summary" element={<VatSummaryReportPage />} />
          {/* Neither of these is on ACCOUNTING_ONLY_ROUTES, and
              for opposite reasons. The Accountant Pack refuses IN PLACE with
              its own copy, like /close — the generic statement notice would
              be the wrong sentence for a workflow. The basis comparison is
              not gated AT ALL: FR-156's reader is precisely the one who has
              never heard of accrual accounting, so hiding it behind the mode
              switch would hide it from the only person it is for. */}
          <Route path="reports/accountant-pack" element={<AccountantPackPage />} />
          <Route path="reports/basis-comparison" element={<BasisComparisonPage />} />
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

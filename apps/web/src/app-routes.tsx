import { Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '@/auth';
import { AppShell } from '@/components/app-shell.js';
import { AccountDetailPage } from '@/pages/account-detail-page.js';
import { AssetDetailPage } from '@/pages/asset-detail-page.js';
import { AssetsPage } from '@/pages/assets-page.js';
import { AuditTrailPage } from '@/pages/audit-trail-page.js';
import { BillDetailPage } from '@/pages/bill-detail-page.js';
import { BudgetsPage } from '@/pages/budgets-page.js';
import { ChartOfAccountsPage } from '@/pages/chart-of-accounts-page.js';
import { ClientDetailPage } from '@/pages/client-detail-page.js';
import { ClientsPage } from '@/pages/clients-page.js';
import { DashboardPage } from '@/pages/dashboard-page.js';
import { DealDetailPage } from '@/pages/deal-detail-page.js';
import { FounderEquityReportPage } from '@/pages/founder-equity-report-page.js';
import { FounderSettingsPage } from '@/pages/founder-settings-page.js';
import { InvoiceDetailPage } from '@/pages/invoice-detail-page.js';
import { JournalPage } from '@/pages/journal-page.js';
import { JournalDetailPage } from '@/pages/journal-detail-page.js';
import { JournalNewEntryPage } from '@/pages/journal-new-entry-page.js';
import { LoginPage } from '@/pages/login-page.js';
import { MoneyAccountsPage } from '@/pages/money-accounts-page.js';
import { MoneyAccountDetailPage } from '@/pages/money-account-detail-page.js';
import { NotFoundPage } from '@/pages/not-found-page.js';
import { OfficeExpensesPage } from '@/pages/office-expenses-page.js';
import { MoneyDepositsPage } from '@/pages/money-deposits-page.js';
import { ProfitAndLossReportPage } from '@/pages/profit-and-loss-report-page.js';
import { ReconciliationPage } from '@/pages/reconciliation-page.js';
import { ReconciliationWorkspacePage } from '@/pages/reconciliation-workspace-page.js';
import { ReconciliationReportPage } from '@/pages/reconciliation-report-page.js';
import { ReportsPage } from '@/pages/reports-page.js';
import { SubscriptionDetailPage } from '@/pages/subscription-detail-page.js';
import { SubscriptionsPage } from '@/pages/subscriptions-page.js';
import { TagsPage } from '@/pages/tags-page.js';
import { TimelinePage } from '@/pages/timeline-page.js';
import { TrialBalanceReportPage } from '@/pages/trial-balance-report-page.js';
import { UnauthorizedPage } from '@/pages/unauthorized-page.js';
import { VatSummaryReportPage } from '@/pages/vat-summary-report-page.js';
import { VendorDetailPage } from '@/pages/vendor-detail-page.js';
import { VendorsPage } from '@/pages/vendors-page.js';

/**
 * The full route tree — public (`/login`, `/unauthorized`), protected
 * (everything under `<AppShell>`, gated by `<ProtectedRoute>`), and a
 * catch-all 404.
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
          <Route path="money-accounts" element={<MoneyAccountsPage />} />
          <Route path="money-accounts/:id" element={<MoneyAccountDetailPage />} />
          <Route path="chart-of-accounts" element={<ChartOfAccountsPage />} />
          <Route path="chart-of-accounts/:code" element={<AccountDetailPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="tags" element={<TagsPage />} />
          <Route path="audit-trail" element={<AuditTrailPage />} />
          <Route path="reconciliation" element={<ReconciliationPage />} />
          <Route path="reconciliation/:id" element={<ReconciliationWorkspacePage />} />
          <Route path="reconciliation/:id/report" element={<ReconciliationReportPage />} />
          <Route path="clients" element={<ClientsPage />} />
          <Route path="clients/:id" element={<ClientDetailPage />} />
          <Route path="deals/:id" element={<DealDetailPage />} />
          <Route path="invoices/:id" element={<InvoiceDetailPage />} />
          <Route path="office-expenses" element={<OfficeExpensesPage />} />
          <Route path="money-added" element={<MoneyDepositsPage />} />
          <Route path="budgets" element={<BudgetsPage />} />
          <Route path="vendors" element={<VendorsPage />} />
          <Route path="vendors/:id" element={<VendorDetailPage />} />
          <Route path="bills/:id" element={<BillDetailPage />} />
          <Route path="assets" element={<AssetsPage />} />
          <Route path="assets/:id" element={<AssetDetailPage />} />
          <Route path="subscriptions" element={<SubscriptionsPage />} />
          <Route path="subscriptions/:id" element={<SubscriptionDetailPage />} />
          <Route path="reports/trial-balance" element={<TrialBalanceReportPage />} />
          <Route path="reports/founder-equity/:founderId" element={<FounderEquityReportPage />} />
          <Route path="reports/profit-and-loss" element={<ProfitAndLossReportPage />} />
          <Route path="reports/vat-summary" element={<VatSummaryReportPage />} />
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

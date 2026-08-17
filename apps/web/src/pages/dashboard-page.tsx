import { Building2, Users } from 'lucide-react';
import {
  useClientDueReport,
  useDashboard,
  useNeedsAttention,
  useProfitAndLoss,
  useSubscriptions,
  useTimeline,
  useVendorDueReport,
} from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { NeedsAttentionWidget } from '@/components/dashboard/needs-attention-widget.js';
import { MoneySnapshotWidget } from '@/components/dashboard/money-snapshot-widget.js';
import { FounderEquityWidget } from '@/components/dashboard/founder-equity-widget.js';
import { RunwayWidget } from '@/components/dashboard/runway-widget.js';
import { RecentActivityWidget } from '@/components/dashboard/recent-activity-widget.js';
import { ThisMonthPnlWidget } from '@/components/dashboard/this-month-pnl-widget.js';
import { RenewalsDueWidget } from '@/components/dashboard/renewals-due-widget.js';
import { DueWidget } from '@/components/due-tracking/due-widget.js';
import {
  firstOfCurrentMonthIso,
  firstOfPreviousMonthIso,
  lastOfPreviousMonthIso,
  previousMonthLabel,
  todayIso,
} from '@/lib/current-month.js';

/**
 * Founder Home (Architecture §28) — the first real business screen.
 * Entirely a VIEW: every figure comes from `/dashboard` and `/timeline`
 * exactly as the backend computed it (Balance Engine, Financial
 * Calculation Service, Timeline Service). This page performs no
 * arithmetic of its own — it only arranges what those two reads already
 * returned (Architecture DW-02: "no widget introduces new data").
 *
 * Read-only: nothing here mutates state, so there is deliberately no
 * success-feedback toast or confirmation dialog on this page — those
 * belong to the Journal Workspace module, where founder actions actually
 * happen.
 *
 * The two reads fail/load independently on purpose: if Recent Activity
 * is slow or errors, the founder still sees their money snapshot and
 * equity immediately, and vice versa.
 */
export function DashboardPage() {
  const dashboard = useDashboard();
  // FR-176. Its own query, ahead of everything else on the page: the
  // integrity check behind it runs every ledger invariant, and the money
  // figures must not wait on that. It also fails on its own — a broken
  // attention read must never take the founder's money snapshot with it.
  const attention = useNeedsAttention();
  const timeline = useTimeline({ limit: 5 });
  const clientDue = useClientDueReport();
  const vendorDue = useVendorDueReport();
  const thisMonthPnl = useProfitAndLoss(firstOfCurrentMonthIso(), todayIso());
  // FR-171: the same statement for the previous full month. A separate
  // query on purpose — it loads and fails independently, so a slow
  // comparative never delays this month's figures, and if it errors the
  // widget simply renders without the comparison rather than the section
  // disappearing.
  const lastMonthPnl = useProfitAndLoss(firstOfPreviousMonthIso(), lastOfPreviousMonthIso());
  const subscriptions = useSubscriptions();

  return (
    <div className="space-y-8 p-6">
      <h1 className="text-2xl font-semibold text-foreground">Dashboard</h1>

      {/* First on the page, because a founder who has to scroll to find out
          their books do not add up has not been told. */}
      <QueryBoundary
        isLoading={attention.isLoading}
        isError={attention.isError}
        error={attention.error}
        loadingFallback={<Skeleton className="h-24" />}
      >
        {attention.data && <NeedsAttentionWidget report={attention.data} />}
      </QueryBoundary>

      <QueryBoundary
        isLoading={dashboard.isLoading}
        isError={dashboard.isError}
        error={dashboard.error}
        loadingFallback={<DashboardSkeleton />}
      >
        {dashboard.data && (
          <div className="space-y-8">
            <MoneySnapshotWidget snapshot={dashboard.data.moneySnapshot} />
            <FounderEquityWidget founders={dashboard.data.founderEquity} />
            <RunwayWidget runway={dashboard.data.runway} />
          </div>
        )}
      </QueryBoundary>

      <QueryBoundary
        isLoading={clientDue.isLoading}
        isError={clientDue.isError}
        error={clientDue.error}
      >
        {clientDue.data && (
          <DueWidget
            headingId="client-due-heading"
            title="Client Due"
            viewAllHref="/clients"
            viewAllLabel="View all clients"
            totalLabel="Total Client Due"
            overdueTrendLabel="Past 15-day terms"
            icon={Users}
            report={clientDue.data}
          />
        )}
      </QueryBoundary>

      <QueryBoundary
        isLoading={vendorDue.isLoading}
        isError={vendorDue.isError}
        error={vendorDue.error}
      >
        {vendorDue.data && (
          <DueWidget
            headingId="vendor-due-heading"
            title="Vendor Due"
            viewAllHref="/vendors"
            viewAllLabel="View all vendors"
            totalLabel="Total Vendor Due"
            overdueTrendLabel="Founder-supplied due dates"
            icon={Building2}
            report={vendorDue.data}
          />
        )}
      </QueryBoundary>

      <QueryBoundary
        isLoading={thisMonthPnl.isLoading}
        isError={thisMonthPnl.isError}
        error={thisMonthPnl.error}
      >
        {thisMonthPnl.data && (
          <ThisMonthPnlWidget
            pnl={thisMonthPnl.data}
            previousPnl={lastMonthPnl.data}
            previousLabel={previousMonthLabel()}
          />
        )}
      </QueryBoundary>

      <QueryBoundary
        isLoading={subscriptions.isLoading}
        isError={subscriptions.isError}
        error={subscriptions.error}
      >
        {subscriptions.data && (
          <RenewalsDueWidget
            subscriptions={subscriptions.data.items}
            reminderWindowDays={subscriptions.data.reminderWindowDays}
          />
        )}
      </QueryBoundary>

      <QueryBoundary
        isLoading={timeline.isLoading}
        isError={timeline.isError}
        error={timeline.error}
      >
        {timeline.data && <RecentActivityWidget entries={timeline.data.items} />}
      </QueryBoundary>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div
      className="grid grid-cols-1 gap-4 sm:grid-cols-3"
      role="status"
      aria-label="Loading dashboard"
    >
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-24" />
      ))}
    </div>
  );
}

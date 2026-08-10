import { useNavigate } from 'react-router-dom';
import { Percent, Scale, TrendingUp, UserCircle } from 'lucide-react';
import { useFounders } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { ReportCard } from '@/components/report-card.js';

function ReportsSkeleton() {
  return (
    <div
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
      role="status"
      aria-label="Loading Reports"
    >
      {Array.from({ length: 3 }).map((_, i) => (
        <Skeleton key={i} className="h-32 w-full" />
      ))}
    </div>
  );
}

/**
 * Read-only report listing (Architecture §26). Every report card below
 * leads to a page that renders exactly what the backend's Report Service
 * computed -- React never sums, nets, or derives a figure of its own.
 */
export function ReportsPage() {
  const navigate = useNavigate();
  const { data: founders, isLoading, isError, error } = useFounders();

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Reports</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Read-only financial reports, computed entirely by the backend.
        </p>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<ReportsSkeleton />}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <ReportCard
            icon={Scale}
            title="Trial Balance"
            description="Every account's live debit/credit balance, as of now."
            onAction={() => navigate('/reports/trial-balance')}
          />
          <ReportCard
            icon={TrendingUp}
            title="Profit & Loss"
            description="Revenue, expenses, and net profit for a chosen period."
            onAction={() => navigate('/reports/profit-and-loss')}
          />
          <ReportCard
            icon={Percent}
            title="VAT Summary"
            description="VAT collected for a chosen period, plus the current VAT Payable balance."
            onAction={() => navigate('/reports/vat-summary')}
          />
          {(founders ?? []).map((founder) => (
            <ReportCard
              key={founder.id}
              icon={UserCircle}
              title={`${founder.name} — Equity Statement`}
              description="Capital and profit-share entries with running balances."
              onAction={() => navigate(`/reports/founder-equity/${founder.id}`)}
            />
          ))}
        </div>
      </QueryBoundary>
    </div>
  );
}

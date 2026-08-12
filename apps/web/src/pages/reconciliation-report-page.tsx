import { useNavigate, useParams, Link } from 'react-router-dom';
import { FileText } from 'lucide-react';
import {
  useReconciliationReport,
  useReconciliationWorkspace,
  useReopenReconciliation,
} from '@/query';
import { ApiError } from '@/api';
import { BrandLogo } from '@/components/brand/brand-logo.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.js';
import { Button } from '@/components/ui/button.js';
import { Alert, AlertDescription } from '@/components/ui/alert.js';
import { EmptyState } from '@/components/empty-state.js';
import { formatMoney } from '@/lib/format-money.js';

/**
 * The Reconciliation Report (Architecture §12.3) — render/export/print
 * only, same discipline as the Financial Reports module. Documents Vault
 * storage is explicitly deferred (founder decision 2026-07-21); this page
 * is the report's only home for now.
 */
export function ReconciliationReportPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data: workspace } = useReconciliationWorkspace(id);
  const { data: report, isLoading, isError, error } = useReconciliationReport(id);
  const reopenMutation = useReopenReconciliation();

  function handleReopen() {
    if (!id) return;
    reopenMutation.mutate(id, { onSuccess: () => navigate(`/reconciliation/${id}`) });
  }

  return (
    <div className="space-y-6 p-6 print:p-0">
      <div className="hidden items-center justify-between border-b border-black pb-4 print:mb-4 print:flex">
        <BrandLogo variant="full" className="h-8 w-auto" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Reconciliation Report</h1>
          {workspace && (
            <p className="mt-1 text-sm text-muted-foreground">
              {workspace.statementImport.fileName} —{' '}
              {workspace.statementImport.periodStart.slice(0, 10)} to{' '}
              {workspace.statementImport.periodEnd.slice(0, 10)}
            </p>
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => window.print()}>
            Print
          </Button>
          <Button
            variant="outline"
            disabled={reopenMutation.isPending}
            onClick={handleReopen}
            title="Allowed until Fiscal Period Locking exists (founder decision 2026-07-21)"
          >
            {reopenMutation.isPending ? 'Reopening…' : 'Reopen reconciliation'}
          </Button>
        </div>
      </div>

      {reopenMutation.isError && (
        <Alert variant="destructive">
          <AlertDescription>
            {reopenMutation.error instanceof ApiError
              ? reopenMutation.error.message
              : 'Could not reopen.'}
          </AlertDescription>
        </Alert>
      )}

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<Skeleton className="h-64 w-full" />}
      >
        {!report && (
          <EmptyState
            icon={FileText}
            title="No report yet"
            description="This reconciliation hasn't been completed — a report is generated on completion."
          />
        )}
        {report && (
          <Card>
            <CardHeader>
              <CardTitle>Summary</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
                <SummaryRow
                  label="Statement opening balance"
                  value={formatMoney(report.openingBalance)}
                />
                <SummaryRow
                  label="Statement closing balance"
                  value={formatMoney(report.closingBalance)}
                />
                <SummaryRow
                  label="Confirmed this period"
                  value={formatMoney(report.confirmedTotal)}
                />
                <SummaryRow
                  label="Outstanding (carried forward)"
                  value={formatMoney(report.outstandingTotal)}
                />
                <SummaryRow
                  label="Adjusted book balance"
                  value={formatMoney(report.adjustedBookBalance)}
                />
                <SummaryRow label="Difference" value={formatMoney(report.difference)} emphasize />
              </dl>
              <div className="mt-6 grid grid-cols-2 gap-3 border-t border-border pt-4 text-sm sm:grid-cols-4">
                <SummaryRow label="Unknowns classified" value={String(report.unknownCount)} />
                <SummaryRow label="Duplicates resolved" value={String(report.duplicateCount)} />
                <SummaryRow label="Anomalies investigated" value={String(report.anomalyCount)} />
                <SummaryRow label="Corrections posted" value={String(report.correctionCount)} />
              </div>
            </CardContent>
          </Card>
        )}
      </QueryBoundary>

      <p className="print:hidden text-xs text-muted-foreground">
        <Link to={`/reconciliation/${id}`} className="text-primary hover:underline">
          Back to matching workspace
        </Link>
      </p>
    </div>
  );
}

function SummaryRow({
  label,
  value,
  emphasize,
}: {
  label: string;
  value: string;
  emphasize?: boolean;
}) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd
        className={`tabular-nums ${emphasize ? 'font-semibold text-foreground' : 'font-medium text-foreground'}`}
      >
        {value}
      </dd>
    </div>
  );
}

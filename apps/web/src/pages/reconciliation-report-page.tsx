import { useMemo } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { FileText } from 'lucide-react';
import type { ReconciliationReportDto } from '@nfos/shared';
import {
  useReconciliationReport,
  useReconciliationWorkspace,
  useReopenReconciliation,
} from '@/query';
import { ApiError } from '@/api';
import { HowToReadThis } from '@/components/learning/how-to-read-this.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { Alert, AlertDescription } from '@/components/ui/alert.js';
import { EmptyState } from '@/components/empty-state.js';
import {
  StatementFooter,
  StatementModeBridge,
  StatementPageHeader,
  StatementTable,
  reportHeaderView,
  type StatementRow,
} from '@/components/statements';

/**
 * The Reconciliation Report (Architecture §12.3) — render/export/print
 * only, same discipline as the Financial Reports module. Documents Vault
 * storage is explicitly deferred (founder decision 2026-07-21); this page
 * is the report's only home for now.
 *
 * ── What changed and why ────────────────────────────────────────────────
 *
 * The title and the period used to sit INSIDE the `print:hidden` wrapper
 * that also held the buttons, so a printed copy carried a logo and nothing
 * else identifying it — no report name, no period, no basis, no generation
 * time (P-02, P-03). `print:hidden` now belongs to the buttons alone, and
 * the page states its identity through the same chrome every other
 * statement uses. The figures moved out of a `<dl>` and into a real money
 * column, right-aligned (T-01/N-02), and the period is written as dates
 * rather than as the raw ISO strings the DTO carries (§7.3).
 */

const BASIS_NOTE =
  'Accrual basis — the book side of this comparison is the ledger as posted, whether or not ' +
  'the money has yet cleared the bank. That is exactly why confirmed and outstanding items ' +
  'are counted separately below.';

const SIMPLE_BASIS_NOTE =
  'The book side of this comparison counts every payment your own records show, whether or ' +
  'not the bank has cleared it yet. That is exactly why money confirmed and money still ' +
  'outstanding are counted separately below.';

export function ReconciliationReportPage() {
  return (
    <StatementModeBridge>
      <ReconciliationReportScreen />
    </StatementModeBridge>
  );
}

function ReconciliationReportScreen() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data: workspace } = useReconciliationWorkspace(id);
  const { data: report, isLoading, isError, error } = useReconciliationReport(id);
  const reopenMutation = useReopenReconciliation();

  function handleReopen() {
    if (!id) return;
    reopenMutation.mutate(id, { onSuccess: () => navigate(`/reconciliation/${id}`) });
  }

  const statementImport = workspace?.statementImport;

  return (
    <div className="statement-page space-y-6 p-6 print:p-0">
      {/* FR-185 — every report says what to DO with it, not what it means.
          Closed by default and hidden in print (Document 8 §14). */}
      <HowToReadThis report="reconciliation" className="print:hidden" />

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
          <ReconciliationReportBody
            report={report}
            fileName={statementImport?.fileName ?? null}
            periodStart={statementImport?.periodStart ?? null}
            periodEnd={statementImport?.periodEnd ?? null}
            onReopen={handleReopen}
            reopening={reopenMutation.isPending}
          />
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

function ReconciliationReportBody({
  report,
  fileName,
  periodStart,
  periodEnd,
  onReopen,
  reopening,
}: {
  report: ReconciliationReportDto;
  fileName: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  onReopen: () => void;
  reopening: boolean;
}) {
  // `createdAt` is the backend's own record of when it produced this
  // report — a real generation timestamp rather than a clock reading taken
  // when the page happened to render (P-03).
  const header = useMemo(
    () =>
      reportHeaderView({
        periodStart,
        periodEnd,
        generatedAt: report.createdAt,
        basisNote: BASIS_NOTE,
        simpleBasisNote: SIMPLE_BASIS_NOTE,
      }),
    [periodStart, periodEnd, report.createdAt],
  );

  const balanceRows: StatementRow[] = [
    {
      key: 'opening',
      kind: 'line',
      label: 'Statement opening balance',
      moneyValues: [report.openingBalance],
    },
    {
      key: 'closing',
      kind: 'line',
      label: 'Statement closing balance',
      moneyValues: [report.closingBalance],
    },
    {
      key: 'confirmed',
      kind: 'line',
      label: 'Confirmed this period',
      moneyValues: [report.confirmedTotal],
    },
    {
      key: 'outstanding',
      kind: 'line',
      label: 'Outstanding (carried forward)',
      moneyValues: [report.outstandingTotal],
    },
    {
      key: 'adjusted',
      kind: 'subtotal',
      label: 'Adjusted book balance',
      moneyValues: [report.adjustedBookBalance],
    },
    {
      // T-04: the figure the whole report exists to produce, ruled as final.
      key: 'difference',
      kind: 'total',
      label: 'Difference',
      moneyValues: [report.difference],
    },
  ];

  const countRows: StatementRow[] = [
    {
      key: 'unknown',
      kind: 'line',
      label: 'Unknowns classified',
      extra: String(report.unknownCount),
    },
    {
      key: 'duplicate',
      kind: 'line',
      label: 'Duplicates resolved',
      extra: String(report.duplicateCount),
    },
    {
      key: 'anomaly',
      kind: 'line',
      label: 'Anomalies investigated',
      extra: String(report.anomalyCount),
    },
    {
      key: 'correction',
      kind: 'line',
      // Was "Corrections posted". "Posting" is one of §13.3's fourteen Tier
      // 1 terms and this page is reachable from Bank matching, which is in
      // the Simple-mode navigation.
      label: 'Corrections made',
      extra: String(report.correctionCount),
    },
  ];

  return (
    <div className="statement-surface max-w-[1180px] space-y-6 rounded-lg border border-border bg-card p-4 sm:p-6">
      <StatementPageHeader
        header={header}
        title="Reconciliation Report"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              Print
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={reopening}
              onClick={onReopen}
              title="Allowed until Fiscal Period Locking exists (founder decision 2026-07-21)"
            >
              {reopening ? 'Reopening…' : 'Reopen reconciliation'}
            </Button>
          </>
        }
      />

      {/* P-02: which statement file this report is about, on paper as well
          as on screen. */}
      {fileName ? (
        <p className="text-sm text-muted-foreground">Statement file: {fileName}</p>
      ) : null}

      <StatementTable
        caption="Reconciliation Report — balances"
        summary={
          'The bank statement, then what has been confirmed against it and what is still ' +
          'outstanding, then the adjusted book balance. The double rule beneath the last row ' +
          'marks the difference between the two sides.'
        }
        rowHeaderLabel="Figure"
        moneyColumnLabels={['Amount']}
        rows={balanceRows}
        minWidthClassName="min-w-[420px]"
      />

      <StatementTable
        caption="Reconciliation Report — items resolved"
        summary="How many of each kind of exception were dealt with during this reconciliation."
        rowHeaderLabel="Item"
        moneyColumnLabels={[]}
        extraLabel="Count"
        rows={countRows}
        minWidthClassName="min-w-[320px]"
      />

      <StatementFooter header={header} />
    </div>
  );
}

import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import type { VatSummaryDto } from '@nfos/shared';
import { useVatSummary } from '@/query';
import { HowToReadThis } from '@/components/learning/how-to-read-this.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import {
  StatementFooter,
  StatementModeBridge,
  StatementNote,
  StatementPageHeader,
  StatementTable,
  formatPeriodShort,
  formatStatementDateLong,
  generatedAtFrom,
  reportHeaderView,
  type StatementRow,
} from '@/components/statements';
import { downloadCsv } from '@/lib/csv-export.js';
import { firstOfCurrentMonthIso, todayIso } from '@/lib/current-month.js';

/**
 * Tax/VAT Tracking (Architecture M14, founder decision 2026-08-10) — V1
 * minimal scope. Entirely read-only, exactly like the other reports on this
 * page: every figure is the backend's Report Service output verbatim
 * (`2300 VAT Payable`'s period movement and current balance) — React never
 * computes a VAT figure itself. No tax-provision tracker, no remittance
 * workflow, no multi-rate engine — see DECISIONS.md.
 *
 * Rendered through the statement chrome so it states its basis, its period
 * and when it was produced (INV-18, §7.2, P-02, P-03), and so the two
 * figures sit in a real money column rather than in two cards.
 */

function ReportSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading VAT Summary">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

function buildCsvRows(report: VatSummaryDto): string[][] {
  return [
    ['Period start', report.startDate],
    ['Period end', report.endDate],
    ['VAT collected in period', report.vatCollected],
    ['Current VAT Payable balance', report.vatPayableBalance],
  ];
}

/** The route component: the body below renders in the reader's own mode
 * (§2.1) — the same figures, a different vocabulary (D4). */
export function VatSummaryReportPage() {
  return (
    <StatementModeBridge>
      <VatSummaryScreen />
    </StatementModeBridge>
  );
}

function VatSummaryScreen() {
  const [startDate, setStartDate] = useState(firstOfCurrentMonthIso());
  const [endDate, setEndDate] = useState(todayIso());
  const {
    data: report,
    isLoading,
    isError,
    error,
    dataUpdatedAt,
  } = useVatSummary(startDate, endDate);

  function handleExport() {
    if (!report) return;
    downloadCsv(
      `vat-summary-${startDate}-to-${endDate}.csv`,
      ['Field', 'Value'],
      buildCsvRows(report),
    );
  }

  return (
    <div className="statement-page space-y-6 p-6 print:p-0">
      <Button asChild variant="ghost" size="sm" className="-ml-2 print:hidden">
        <Link to="/reports">
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to Reports
        </Link>
      </Button>

      {/* FR-185 — every report says what to DO with it, not what it
          means. Closed by default and hidden in print (Document 8 §14). */}
      <HowToReadThis report="vat-summary" className="print:hidden" />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:max-w-md print:hidden">
        <div className="space-y-1.5">
          <Label htmlFor="vat-start-date">Start date</Label>
          <Input
            id="vat-start-date"
            type="date"
            value={startDate}
            max={endDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="vat-end-date">End date</Label>
          <Input
            id="vat-end-date"
            type="date"
            value={endDate}
            min={startDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </div>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<ReportSkeleton />}
      >
        {report && (
          <VatSummaryBody report={report} onExport={handleExport} generatedAt={dataUpdatedAt} />
        )}
      </QueryBoundary>
    </div>
  );
}

function VatSummaryBody({
  report,
  onExport,
  generatedAt,
}: {
  report: VatSummaryDto;
  onExport: () => void;
  generatedAt: number;
}) {
  const periodLabel = formatPeriodShort(report.startDate, report.endDate);
  const generatedIso = generatedAtFrom(generatedAt);
  const header = useMemo(
    () =>
      reportHeaderView({
        periodStart: report.startDate,
        periodEnd: report.endDate,
        generatedAt: generatedIso,
      }),
    [report.startDate, report.endDate, generatedIso],
  );

  const rows: StatementRow[] = [
    {
      key: 'collected',
      kind: 'line',
      label: 'VAT collected in period',
      moneyValues: [report.vatCollected],
    },
    {
      key: 'balance',
      // Deliberately not a `total`: T-04's double rule means "this is the
      // final figure, and it is the sum of the ones above it". This balance
      // is neither — it is a second, independent figure on a different
      // clock, and ruling it like a total would assert an arithmetic
      // relationship that does not exist.
      kind: 'line',
      label: 'Current VAT Payable balance',
      // The two figures are not on the same clock, and a single money
      // column would otherwise imply they are: the first is the period's
      // movement, the second is the balance since the business began.
      note: `as at ${formatStatementDateLong(generatedIso)}`,
      moneyValues: [report.vatPayableBalance],
    },
  ];

  return (
    <div className="statement-surface max-w-[1180px] space-y-6 rounded-lg border border-border bg-card p-4 sm:p-6">
      <StatementPageHeader
        header={header}
        title="VAT Summary"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={onExport}>
              <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Export CSV
            </Button>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Print
            </Button>
          </>
        }
      />

      <StatementTable
        caption={`VAT Summary for ${periodLabel}`}
        summary={
          'Two figures: the VAT collected during the chosen period, and the balance still ' +
          'owed, which covers everything since the business began rather than the period.'
        }
        rowHeaderLabel="Figure"
        moneyColumnLabels={['Amount']}
        rows={rows}
        minWidthClassName="min-w-[420px]"
      />

      <StatementNote title="What this covers">
        <p>
          The first figure is the movement on VAT Payable for the chosen period. The second is what
          is owed in total right now — it is not bounded by the period above, so changing the dates
          does not change it.
        </p>
      </StatementNote>

      <StatementFooter header={header} />
    </div>
  );
}

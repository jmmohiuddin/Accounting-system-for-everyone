import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import type { FounderEquityStatementDto, FounderEquityStatementLineDto } from '@nfos/shared';
import { useFounderEquityStatement } from '@/query';
import { HowToReadThis } from '@/components/learning/how-to-read-this.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import {
  StatementFooter,
  StatementModeBridge,
  StatementPageHeader,
  StatementTable,
  formatStatementDate,
  generatedAtFrom,
  reportHeaderView,
  type StatementRow,
} from '@/components/statements';
import { entryTypeLabel } from '@/lib/journal-entry-type.js';
import { downloadCsv } from '@/lib/csv-export.js';

/**
 * The Founder Equity Statement — entirely read-only. Every figure (each
 * entry's amount and running balance, plus the closing Capital and Profit
 * Share totals) is the backend's Report Service output verbatim; React
 * never sums or nets a balance. No entry-level filtering here (unlike Trial
 * Balance): a running-balance ledger is inherently sequential, so narrowing
 * which rows show would fragment a number that only makes sense in the
 * context of every row before it.
 *
 * ── The date this statement states, and the one it cannot ───────────────
 *
 * `getFounderEquityStatement` takes no date bound at all — it is
 * since-inception by design, and the API's own scope note says so. So this
 * statement cannot honestly print "As at 17 August 2026": that would be a
 * claim about coverage the endpoint does not make. It states its coverage
 * in words instead, and the footer's generation timestamp gives the reader
 * the moment the figures were read (INV-18, §7.2).
 */

function ReportSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Equity Statement">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

function entryRows(
  key: string,
  entries: FounderEquityStatementLineDto[],
  closingLabel: string,
  closing: string,
): StatementRow[] {
  const rows: StatementRow[] = entries.map((entry, index) => ({
    key: `${key}-${entry.referenceNumber}-${index}`,
    kind: 'line',
    label: formatStatementDate(entry.date),
    note: (
      <>
        <span className="font-mono tabular-nums">{entry.referenceNumber}</span>
        {' · '}
        <span>{entryTypeLabel(entry.entryType)}</span>
      </>
    ),
    moneyValues: [entry.amount, entry.runningBalance],
  }));

  // §11.3: a section with no entries says so, and still shows its closing
  // balance — the backend's zero is information, not an empty table.
  if (entries.length === 0) {
    rows.push({ key: `${key}-empty`, kind: 'line', label: 'No entries.' });
  }

  rows.push({
    key: `${key}-closing`,
    kind: 'total',
    label: closingLabel,
    // No movement of its own: a closing balance is where the running
    // balance ended, not an amount that was put in on that day.
    moneyValues: [null, closing],
  });

  return rows;
}

function entriesToCsvRows(entries: FounderEquityStatementLineDto[]): string[][] {
  return entries.map((entry) => [
    entry.date,
    entry.referenceNumber,
    entryTypeLabel(entry.entryType),
    entry.amount,
    entry.runningBalance,
  ]);
}

/** The route component: the body below renders in the reader's own mode
 * (§2.1) — the same figures, a different vocabulary (D4). */
export function FounderEquityReportPage() {
  return (
    <StatementModeBridge>
      <FounderEquityScreen />
    </StatementModeBridge>
  );
}

function FounderEquityScreen() {
  const { founderId } = useParams<{ founderId: string }>();
  const {
    data: statement,
    isLoading,
    isError,
    error,
    dataUpdatedAt,
  } = useFounderEquityStatement(founderId);

  function handleExport() {
    if (!statement) return;
    const rows = [
      ...entriesToCsvRows(statement.capitalEntries).map((r) => ['Capital', ...r]),
      ...entriesToCsvRows(statement.profitShareEntries).map((r) => ['Profit Share', ...r]),
    ];
    downloadCsv(
      `founder-equity-${statement.founderName.replace(/\s+/g, '-').toLowerCase()}.csv`,
      ['Section', 'Date', 'Reference', 'Type', 'Amount', 'Running Balance'],
      rows,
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
      <HowToReadThis report="founder-equity" className="print:hidden" />

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<ReportSkeleton />}
      >
        {statement && (
          <FounderEquityBody
            statement={statement}
            onExport={handleExport}
            generatedAt={dataUpdatedAt}
          />
        )}
      </QueryBoundary>
    </div>
  );
}

function FounderEquityBody({
  statement,
  onExport,
  generatedAt,
}: {
  statement: FounderEquityStatementDto;
  onExport: () => void;
  generatedAt: number;
}) {
  const header = useMemo(
    () =>
      reportHeaderView({
        coverage: 'Every entry since the business began',
        generatedAt: generatedAtFrom(generatedAt),
      }),
    [generatedAt],
  );

  const capitalRows = useMemo(
    () =>
      entryRows('capital', statement.capitalEntries, 'Closing Capital', statement.closingCapital),
    [statement.capitalEntries, statement.closingCapital],
  );
  const profitShareRows = useMemo(
    () =>
      entryRows(
        'profit-share',
        statement.profitShareEntries,
        'Closing Profit Share',
        statement.closingProfitShare,
      ),
    [statement.profitShareEntries, statement.closingProfitShare],
  );

  const title = `${statement.founderName} — Equity Statement`;

  return (
    <div className="statement-surface max-w-[1180px] space-y-6 rounded-lg border border-border bg-card p-4 sm:p-6">
      <StatementPageHeader
        header={header}
        title={title}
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

      <section className="statement-block space-y-3">
        <h2 className="text-lg font-semibold text-foreground">Capital</h2>
        <StatementTable
          caption={`${title} — Capital`}
          summary={
            'One row per entry, oldest first, with the running balance after it. The double ' +
            'rule beneath the last row marks the closing balance.'
          }
          rowHeaderLabel="Date"
          moneyColumnLabels={['Amount', 'Running Balance']}
          rows={capitalRows}
          minWidthClassName="min-w-[560px]"
        />
      </section>

      <section className="statement-block space-y-3">
        <h2 className="text-lg font-semibold text-foreground">Profit Share</h2>
        <StatementTable
          caption={`${title} — Profit Share`}
          summary={
            'One row per entry, oldest first, with the running balance after it. The double ' +
            'rule beneath the last row marks the closing balance.'
          }
          rowHeaderLabel="Date"
          moneyColumnLabels={['Amount', 'Running Balance']}
          rows={profitShareRows}
          minWidthClassName="min-w-[560px]"
        />
      </section>

      <StatementFooter header={header} />
    </div>
  );
}

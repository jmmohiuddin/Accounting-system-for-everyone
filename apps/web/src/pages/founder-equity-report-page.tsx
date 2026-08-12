import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Download, Printer, UserCircle } from 'lucide-react';
import type { FounderEquityStatementLineDto } from '@nfos/shared';
import { useFounderEquityStatement } from '@/query';
import { BrandLogo } from '@/components/brand/brand-logo.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { StatCard } from '@/components/stat-card.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatMoney } from '@/lib/format-money.js';
import { entryTypeLabel } from '@/lib/journal-entry-type.js';
import { downloadCsv } from '@/lib/csv-export.js';

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function ReportSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Equity Statement">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

function EntriesTable({ entries }: { entries: FounderEquityStatementLineDto[] }) {
  if (entries.length === 0) {
    return <p className="text-sm text-muted-foreground">No entries.</p>;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Date</TableHead>
          <TableHead>Reference</TableHead>
          <TableHead>Type</TableHead>
          <TableHead className="text-right">Amount</TableHead>
          <TableHead className="text-right">Running Balance</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map((entry, i) => (
          <TableRow key={`${entry.referenceNumber}-${i}`}>
            <TableCell className="text-muted-foreground">{formatDate(entry.date)}</TableCell>
            <TableCell className="font-mono text-xs tabular-nums">
              {entry.referenceNumber}
            </TableCell>
            <TableCell>{entryTypeLabel(entry.entryType)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatMoney(entry.amount)}</TableCell>
            <TableCell className="text-right tabular-nums">
              {formatMoney(entry.runningBalance)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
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

/**
 * Entirely read-only. Every figure -- each entry's amount and running
 * balance, plus the closing Capital/Profit Share totals -- is the backend's
 * Report Service output verbatim; React never sums or nets a balance. No
 * entry-level filtering here (unlike Trial Balance): a running-balance
 * ledger is inherently sequential, so narrowing which rows show would
 * fragment a number that only makes sense in the context of every row
 * before it.
 */
export function FounderEquityReportPage() {
  const { founderId } = useParams<{ founderId: string }>();
  const { data: statement, isLoading, isError, error } = useFounderEquityStatement(founderId);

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
    <div className="space-y-6 p-6 print:p-0">
      <div className="hidden items-center justify-between border-b border-black pb-4 print:mb-4 print:flex">
        <BrandLogo variant="full" className="h-8 w-auto" />
      </div>
      <Button asChild variant="ghost" size="sm" className="-ml-2 print:hidden">
        <Link to="/reports">
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to Reports
        </Link>
      </Button>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<ReportSkeleton />}
      >
        {statement && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-2">
                <UserCircle className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                <h1 className="text-xl font-semibold text-foreground">
                  {statement.founderName} — Equity Statement
                </h1>
              </div>

              <div className="flex items-center gap-2 print:hidden">
                <Button variant="outline" size="sm" onClick={handleExport}>
                  <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  Export CSV
                </Button>
                <Button variant="outline" size="sm" onClick={() => window.print()}>
                  <Printer className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  Print
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <StatCard label="Closing Capital" value={formatMoney(statement.closingCapital)} />
              <StatCard
                label="Closing Profit Share"
                value={formatMoney(statement.closingProfitShare)}
              />
            </div>

            <div className="space-y-3">
              <h2 className="text-lg font-semibold text-foreground">Capital</h2>
              <EntriesTable entries={statement.capitalEntries} />
            </div>

            <div className="space-y-3">
              <h2 className="text-lg font-semibold text-foreground">Profit Share</h2>
              <EntriesTable entries={statement.profitShareEntries} />
            </div>
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}

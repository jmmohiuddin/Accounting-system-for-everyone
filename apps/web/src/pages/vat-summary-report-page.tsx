import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, Percent, Printer } from 'lucide-react';
import type { VatSummaryDto } from '@nfos/shared';
import { useVatSummary } from '@/query';
import { BrandLogo } from '@/components/brand/brand-logo.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { StatCard } from '@/components/stat-card.js';
import { formatMoney } from '@/lib/format-money.js';
import { downloadCsv } from '@/lib/csv-export.js';
import { firstOfCurrentMonthIso, todayIso } from '@/lib/current-month.js';

function ReportSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading VAT Summary">
      <Skeleton className="h-6 w-48" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
    </div>
  );
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function buildCsvRows(report: VatSummaryDto): string[][] {
  return [
    ['Period start', report.startDate],
    ['Period end', report.endDate],
    ['VAT collected in period', report.vatCollected],
    ['Current VAT Payable balance', report.vatPayableBalance],
  ];
}

/**
 * Tax/VAT Tracking (Architecture M14, founder decision 2026-08-10) — V1
 * minimal scope. Entirely read-only, exactly like the other reports on
 * this page: every figure is the backend's Report Service output
 * verbatim (`2300 VAT Payable`'s period movement and current balance) —
 * React never computes a VAT figure itself. No tax-provision tracker, no
 * remittance workflow, no multi-rate engine — see DECISIONS.md.
 */
export function VatSummaryReportPage() {
  const [startDate, setStartDate] = useState(firstOfCurrentMonthIso());
  const [endDate, setEndDate] = useState(todayIso());
  const { data: report, isLoading, isError, error } = useVatSummary(startDate, endDate);

  function handleExport() {
    if (!report) return;
    downloadCsv(
      `vat-summary-${startDate}-to-${endDate}.csv`,
      ['Field', 'Value'],
      buildCsvRows(report),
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

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Percent className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            <h1 className="text-xl font-semibold text-foreground">VAT Summary</h1>
          </div>
          {report && (
            <p className="mt-1 text-sm text-muted-foreground">
              {formatDate(report.startDate)} — {formatDate(report.endDate)}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 print:hidden">
          <Button variant="outline" size="sm" onClick={handleExport} disabled={!report}>
            <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Export CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Print
          </Button>
        </div>
      </div>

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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <StatCard label="VAT collected in period" value={formatMoney(report.vatCollected)} />
            <StatCard
              label="Current VAT Payable balance"
              value={formatMoney(report.vatPayableBalance)}
            />
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}

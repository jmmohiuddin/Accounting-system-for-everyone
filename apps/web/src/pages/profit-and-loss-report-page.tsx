import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, Printer, TrendingUp } from 'lucide-react';
import type { ProfitAndLossDto, ProfitAndLossLineDto } from '@nfos/shared';
import { useProfitAndLoss } from '@/query';
import { BrandLogo } from '@/components/brand/brand-logo.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatMoney } from '@/lib/format-money.js';
import { downloadCsv } from '@/lib/csv-export.js';
import { firstOfCurrentMonthIso, todayIso } from '@/lib/current-month.js';

function ReportSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Profit & Loss">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-64 w-full" />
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

function PnlSection({
  title,
  lines,
  totalLabel,
  total,
  emptyMessage,
}: {
  title: string;
  lines: ProfitAndLossLineDto[];
  totalLabel: string;
  total: string;
  emptyMessage: string;
}) {
  return (
    <div className="space-y-2">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      {lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">{emptyMessage}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead>Account</TableHead>
              <TableHead className="text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line) => (
              <TableRow key={line.accountCode}>
                <TableCell className="font-mono text-xs tabular-nums">{line.accountCode}</TableCell>
                <TableCell>{line.accountName}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatMoney(line.amount)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={2}>{totalLabel}</TableCell>
              <TableCell className="text-right tabular-nums">{formatMoney(total)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      )}
    </div>
  );
}

function buildCsvRows(report: ProfitAndLossDto): string[][] {
  const section = (label: string, lines: ProfitAndLossLineDto[]) =>
    lines.map((line) => [label, line.accountCode, line.accountName, line.amount]);
  return [
    ...section('Revenue', report.revenueLines),
    ['Revenue', '', 'Total Revenue', report.totalRevenue],
    ...section('Expenses', report.expenseLines),
    ['Expenses', '', 'Total Expenses', report.totalExpense],
    ['', '', 'Operating Profit', report.operatingProfit],
    ...section('Other Income', report.otherIncomeLines),
    ['Other Income', '', 'Total Other Income', report.totalOtherIncome],
    ...section('Other Expense', report.otherExpenseLines),
    ['Other Expense', '', 'Total Other Expense', report.totalOtherExpense],
    ['', '', 'Net Profit / Loss', report.netProfit],
  ];
}

/**
 * Entirely read-only, exactly like Trial Balance and the Founder Equity
 * Statement -- every figure is the backend's Report Service output
 * verbatim. The date-range inputs only choose WHICH period to ask the
 * backend for; React never sums, nets, or classifies an account itself.
 */
export function ProfitAndLossReportPage() {
  const [startDate, setStartDate] = useState(firstOfCurrentMonthIso());
  const [endDate, setEndDate] = useState(todayIso());
  const { data: report, isLoading, isError, error } = useProfitAndLoss(startDate, endDate);

  function handleExport() {
    if (!report) return;
    downloadCsv(
      `profit-and-loss-${startDate}-to-${endDate}.csv`,
      ['Section', 'Code', 'Line', 'Amount'],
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
            <TrendingUp className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            <h1 className="text-xl font-semibold text-foreground">Profit & Loss</h1>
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
          <Label htmlFor="pnl-start-date">Start date</Label>
          <Input
            id="pnl-start-date"
            type="date"
            value={startDate}
            max={endDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pnl-end-date">End date</Label>
          <Input
            id="pnl-end-date"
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
          <div className="space-y-8">
            <PnlSection
              title="Revenue"
              lines={report.revenueLines}
              totalLabel="Total Revenue"
              total={report.totalRevenue}
              emptyMessage="No revenue in this period."
            />
            <PnlSection
              title="Expenses"
              lines={report.expenseLines}
              totalLabel="Total Expenses"
              total={report.totalExpense}
              emptyMessage="No expenses in this period."
            />

            <div className="flex items-center justify-between border-y border-border py-3">
              <span className="font-semibold text-foreground">Operating Profit</span>
              <span className="font-semibold tabular-nums">
                {formatMoney(report.operatingProfit)}
              </span>
            </div>

            <PnlSection
              title="Other Income"
              lines={report.otherIncomeLines}
              totalLabel="Total Other Income"
              total={report.totalOtherIncome}
              emptyMessage="No other income in this period."
            />
            <PnlSection
              title="Other Expense"
              lines={report.otherExpenseLines}
              totalLabel="Total Other Expense"
              total={report.totalOtherExpense}
              emptyMessage="No other expense in this period."
            />

            <div className="flex items-center justify-between border-y-2 border-border py-3 text-lg">
              <span className="font-semibold text-foreground">Net Profit / Loss</span>
              <span className="font-semibold tabular-nums">{formatMoney(report.netProfit)}</span>
            </div>
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}

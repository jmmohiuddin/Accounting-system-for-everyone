import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, Printer, Scale } from 'lucide-react';
import { useTrialBalance } from '@/query';
import { BrandLogo } from '@/components/brand/brand-logo.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Select } from '@/components/ui/select.js';
import { EmptyState } from '@/components/empty-state.js';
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
import { ACCOUNT_TYPE_LABEL, ACCOUNT_TYPES } from '@/lib/account-type.js';
import { downloadCsv } from '@/lib/csv-export.js';
import type { AccountType } from '@nfos/shared';

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function ReportSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Trial Balance">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

/**
 * Entirely read-only. Every figure -- each line's debit/credit balance, the
 * report totals, and the "balanced" verdict -- is the backend's Report
 * Service output verbatim; React never sums a column or nets a balance.
 * Search/type filtering only narrows which already-fetched rows are shown.
 */
export function TrialBalanceReportPage() {
  const { data: report, isLoading, isError, error } = useTrialBalance();
  const [search, setSearch] = useState('');
  const [type, setType] = useState<AccountType | ''>('');

  const filteredLines = useMemo(() => {
    if (!report) return [];
    const q = search.trim().toLowerCase();
    return report.lines.filter((line) => {
      if (
        q &&
        !line.accountName.toLowerCase().includes(q) &&
        !line.accountCode.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (type && line.type !== type) return false;
      return true;
    });
  }, [report, search, type]);

  function handleExport() {
    if (!report) return;
    downloadCsv(
      `trial-balance-${report.asOf.slice(0, 10)}.csv`,
      ['Code', 'Name', 'Type', 'Debit', 'Credit'],
      filteredLines.map((line) => [
        line.accountCode,
        line.accountName,
        ACCOUNT_TYPE_LABEL[line.type],
        line.debitBalance,
        line.creditBalance,
      ]),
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
        {report && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <Scale className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  <h1 className="text-xl font-semibold text-foreground">Trial Balance</h1>
                  <Badge variant={report.balanced ? 'success' : 'destructive'}>
                    {report.balanced ? 'Balanced' : 'Not Balanced'}
                  </Badge>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  As of {formatDate(report.asOf)}
                </p>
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

            {report.lines.length > 0 && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 print:hidden">
                <div className="space-y-1.5">
                  <Label htmlFor="trial-balance-search">Search</Label>
                  <Input
                    id="trial-balance-search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by name or code…"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="trial-balance-type-filter">Type</Label>
                  <Select
                    id="trial-balance-type-filter"
                    value={type}
                    onChange={(e) => setType(e.target.value as AccountType | '')}
                  >
                    <option value="">All types</option>
                    {ACCOUNT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {ACCOUNT_TYPE_LABEL[t]}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            )}

            {report.lines.length === 0 ? (
              <EmptyState
                icon={Scale}
                title="No account activity yet"
                description="Every account currently has a zero balance, so there's nothing to list. Post a journal entry to see it here."
              />
            ) : filteredLines.length === 0 ? (
              <EmptyState
                icon={Scale}
                title="No accounts match these filters"
                description="Try clearing a filter or searching for a different name."
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Debit</TableHead>
                    <TableHead className="text-right">Credit</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredLines.map((line) => (
                    <TableRow key={line.accountCode}>
                      <TableCell className="font-mono text-xs tabular-nums">
                        {line.accountCode}
                      </TableCell>
                      <TableCell>{line.accountName}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {ACCOUNT_TYPE_LABEL[line.type]}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatMoney(line.debitBalance)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatMoney(line.creditBalance)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={3}>Total</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMoney(report.totalDebit)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMoney(report.totalCredit)}
                    </TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            )}
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}

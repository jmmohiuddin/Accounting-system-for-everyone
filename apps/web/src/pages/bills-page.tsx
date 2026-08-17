import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Receipt } from 'lucide-react';
import type { BillDto } from '@nfos/shared';
import { useBills, useVendors } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { EmptyState } from '@/components/empty-state.js';
import { FilterChips } from '@/components/ui/filter-chips.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { DueStatusBadge } from '@/components/due-tracking/due-status-badge.js';
import { formatMoneyPlain } from '@/lib/format-money.js';
import { formatStatementDate } from '@/components/statements/statement-format.js';
import { useTerm } from '@/mode';

/**
 * Every bill in one place — PRD §18, and the mirror of `invoices-page`.
 *
 * A bill was previously reachable only through the vendor who sent it,
 * which answers "what does Acme Supplies want?" and never "what is due this
 * week?". The second question is the one that gets a supplier paid late.
 *
 * The vendor's own reference number gets a column of its own rather than
 * being tucked into the detail page: matching a bill against the paperwork
 * a supplier posted is the reason anyone opens this list with the paperwork
 * in their hand.
 *
 * A6: `totalAmount`, `outstandingAmount`, `status` and `overdue` are
 * live-computed server-side and rendered unchanged. Filtering selects rows
 * by flags the server set; it computes nothing.
 */

const ALL = 'all';
const OVERDUE = 'overdue';
const UNPAID = 'unpaid';
const PAID = 'paid';

function matchesFilter(bill: BillDto, filters: string[]): boolean {
  if (filters.includes(ALL) || filters.length === 0) return true;
  if (filters.includes(OVERDUE) && bill.overdue) return true;
  if (filters.includes(UNPAID) && bill.status !== 'PAID') return true;
  if (filters.includes(PAID) && bill.status === 'PAID') return true;
  return false;
}

function BillsSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading bills">
      {Array.from({ length: 5 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

export function BillsPage() {
  const { mode } = useTerm();
  const bills = useBills();
  const vendors = useVendors();
  const [filters, setFilters] = useState<string[]>([ALL]);

  const vendorNames = useMemo(
    () => new Map((vendors.data ?? []).map((vendor) => [vendor.id, vendor.name])),
    [vendors.data],
  );

  const all = bills.data ?? [];
  const visible = all.filter((bill) => matchesFilter(bill, filters));

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Bills</h1>
        <p className="text-sm text-muted-foreground">
          {mode === 'SIMPLE'
            ? 'Everything you have been billed for, and what is still owed on each of them.'
            : 'Every bill recorded, with its live-computed outstanding amount and status.'}
        </p>
      </div>

      <FilterChips
        label="Filter bills"
        exclusiveValue={ALL}
        value={filters}
        onValueChange={setFilters}
        chips={[
          { value: ALL, label: 'All', count: all.length },
          { value: OVERDUE, label: 'Overdue', count: all.filter((b) => b.overdue).length },
          { value: UNPAID, label: 'Unpaid', count: all.filter((b) => b.status !== 'PAID').length },
          { value: PAID, label: 'Paid', count: all.filter((b) => b.status === 'PAID').length },
        ]}
      />

      <QueryBoundary
        isLoading={bills.isLoading}
        isError={bills.isError}
        error={bills.error}
        loadingFallback={<BillsSkeleton />}
      >
        {all.length === 0 && (
          <EmptyState
            icon={Receipt}
            title="No bills yet"
            description="A bill is recorded against a vendor. Open a vendor to record the first one."
          />
        )}
        {all.length > 0 && visible.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No bills match this filter.
          </p>
        )}
        {visible.length > 0 && (
          <Table
            frozenFirstColumn
            stickyHeader
            caption="Every bill recorded, with what is still owed on each."
          >
            <TableHeader>
              <TableRow>
                <TableHead>Bill</TableHead>
                <TableHead>Vendor</TableHead>
                <TableHead>Their reference</TableHead>
                <TableHead>Due</TableHead>
                <TableHead numeric>Total (৳)</TableHead>
                <TableHead numeric>Outstanding (৳)</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((bill) => (
                <TableRow key={bill.id}>
                  <TableCell>
                    <Link to={`/bills/${bill.id}`} className="font-medium hover:underline">
                      {bill.billNumber}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Link
                      to={`/vendors/${bill.vendorId}`}
                      className="text-muted-foreground hover:underline"
                    >
                      {vendorNames.get(bill.vendorId) ?? 'Unknown vendor'}
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {bill.vendorReferenceNumber ?? '—'}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatStatementDate(bill.dueDate)}
                  </TableCell>
                  <TableCell numeric>{formatMoneyPlain(bill.totalAmount)}</TableCell>
                  <TableCell numeric>{formatMoneyPlain(bill.outstandingAmount)}</TableCell>
                  <TableCell>
                    <DueStatusBadge status={bill.status} overdue={bill.overdue} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </QueryBoundary>
    </div>
  );
}

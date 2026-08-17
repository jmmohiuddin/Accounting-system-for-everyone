import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText } from 'lucide-react';
import type { InvoiceDto } from '@nfos/shared';
import { useClients, useInvoices } from '@/query';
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
import { formatMoneyPlain, formatPercent } from '@/lib/format-money.js';
import { formatStatementDate } from '@/components/statements/statement-format.js';
import { useTerm } from '@/mode';

/**
 * Every invoice in one place — PRD §9.
 *
 * Until now an invoice was reachable only by remembering which client, then
 * which deal, it belonged to. That is a fine way to find one invoice for a
 * customer you are already thinking about and a hopeless way to answer
 * "what is outstanding?", which is the question this list exists for.
 *
 * ── Nothing here is computed (A6) ───────────────────────────────────────
 *
 * `totalAmount`, `outstandingAmount`, `paymentPercentage`, `status` and
 * `overdue` are all live-computed server-side on every read (DU-02) and are
 * rendered exactly as they arrive. The only client-side operation on the
 * list is *selecting* rows by a flag the server already set — that is a
 * filter, not a calculation, and the figures on a filtered row are the same
 * figures as on an unfiltered one.
 */

const ALL = 'all';
const OVERDUE = 'overdue';
const UNPAID = 'unpaid';
const PAID = 'paid';

function matchesFilter(invoice: InvoiceDto, filters: string[]): boolean {
  if (filters.includes(ALL) || filters.length === 0) return true;
  if (filters.includes(OVERDUE) && invoice.overdue) return true;
  if (filters.includes(UNPAID) && invoice.status !== 'PAID') return true;
  if (filters.includes(PAID) && invoice.status === 'PAID') return true;
  return false;
}

function InvoicesSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading invoices">
      {Array.from({ length: 5 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

export function InvoicesPage() {
  const { mode } = useTerm();
  const invoices = useInvoices();
  const clients = useClients();
  const [filters, setFilters] = useState<string[]>([ALL]);

  const clientNames = useMemo(
    () => new Map((clients.data ?? []).map((client) => [client.id, client.name])),
    [clients.data],
  );

  const all = invoices.data ?? [];
  const visible = all.filter((invoice) => matchesFilter(invoice, filters));

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Invoices</h1>
        <p className="text-sm text-muted-foreground">
          {mode === 'SIMPLE'
            ? 'Everything you have billed, and what is still owed on each of them.'
            : 'Every invoice raised, with its live-computed outstanding amount and status.'}
        </p>
      </div>

      <FilterChips
        label="Filter invoices"
        exclusiveValue={ALL}
        value={filters}
        onValueChange={setFilters}
        chips={[
          { value: ALL, label: 'All', count: all.length },
          // C-02: overdue says the word. The chip is the filter; the badge
          // on the row says it again, because a filtered-out state is not
          // something the reader should have to infer.
          { value: OVERDUE, label: 'Overdue', count: all.filter((i) => i.overdue).length },
          { value: UNPAID, label: 'Unpaid', count: all.filter((i) => i.status !== 'PAID').length },
          { value: PAID, label: 'Paid', count: all.filter((i) => i.status === 'PAID').length },
        ]}
      />

      <QueryBoundary
        isLoading={invoices.isLoading}
        isError={invoices.isError}
        error={invoices.error}
        loadingFallback={<InvoicesSkeleton />}
      >
        {all.length === 0 && (
          <EmptyState
            icon={FileText}
            title="No invoices yet"
            description="An invoice is raised from a deal. Open a client, then a deal, to raise the first one."
          />
        )}
        {all.length > 0 && visible.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No invoices match this filter.
          </p>
        )}
        {visible.length > 0 && (
          <Table
            frozenFirstColumn
            stickyHeader
            caption="Every invoice, newest data first, with what is still owed on each."
          >
            <TableHeader>
              <TableRow>
                <TableHead>Invoice</TableHead>
                <TableHead>Client</TableHead>
                <TableHead>Issued</TableHead>
                <TableHead>Due</TableHead>
                {/* N-05: the currency lives in the header, so the repeated
                    rows below drop the symbol and keep their digits
                    aligned. */}
                <TableHead numeric>Total (৳)</TableHead>
                <TableHead numeric>Paid</TableHead>
                <TableHead numeric>Outstanding (৳)</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((invoice) => (
                <TableRow key={invoice.id}>
                  <TableCell>
                    <Link to={`/invoices/${invoice.id}`} className="font-medium hover:underline">
                      {invoice.invoiceNumber}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Link
                      to={`/clients/${invoice.clientId}`}
                      className="text-muted-foreground hover:underline"
                    >
                      {clientNames.get(invoice.clientId) ?? 'Unknown client'}
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatStatementDate(invoice.issueDate)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatStatementDate(invoice.dueDate)}
                  </TableCell>
                  <TableCell numeric>{formatMoneyPlain(invoice.totalAmount)}</TableCell>
                  {/* N-06: one decimal, always — a column where some values
                      carry one and others do not stops aligning. */}
                  <TableCell numeric>{formatPercent(invoice.paymentPercentage)}</TableCell>
                  <TableCell numeric>{formatMoneyPlain(invoice.outstandingAmount)}</TableCell>
                  <TableCell>
                    <DueStatusBadge status={invoice.status} overdue={invoice.overdue} />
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

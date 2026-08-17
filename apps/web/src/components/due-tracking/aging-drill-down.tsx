import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import type { DueStatus } from '@nfos/shared';
import { Button } from '@/components/ui/button.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { DueStatusBadge } from '@/components/due-tracking/due-status-badge.js';
import { formatMoney } from '@/lib/format-money.js';
import { formatStatementDate } from '@/components/statements/statement-format.js';

/**
 * What is behind one cell of an aging matrix — T-07 and D3.
 *
 * "Rafiq Electronics, 61-90 days, ৳ 82,500" is an accusation until one
 * click shows *which* documents make it up. This is that click's
 * destination: the same figure, decomposed into the invoices or bills that
 * add up to it, each one a link to the document itself.
 *
 * Shared between AR and AP because an invoice and a bill are the same
 * shape at this level — a number, a due date, a total, what is left, and
 * how late it is. The caller maps its own DTO into `AgingDocument` rather
 * than this component learning about two registers.
 *
 * ── The figures are the server's, unchanged ─────────────────────────────
 *
 * Nothing here sums anything. The cell total the reader clicked was
 * computed server-side and is passed straight through as `cellTotal`; the
 * rows carry the outstanding amounts the API already computed for each
 * document. If the rows do not visibly add to the total, that is a server
 * bug being shown honestly rather than a client re-total papering over it.
 */
export interface AgingDocument {
  id: string;
  /** `INV-2026-000001` or `BILL-2026-000004`. */
  reference: string;
  dueDate: string;
  totalAmount: string;
  outstandingAmount: string;
  status: DueStatus;
  overdue: boolean;
  /** Where the reference links to — `/invoices/:id` or `/bills/:id`. */
  href: string;
}

export interface AgingDrillDownProps {
  partyName: string;
  bucketLabel: string;
  /** The cell figure the reader clicked, as the server computed it. */
  cellTotal: string;
  documents: AgingDocument[] | undefined;
  isLoading: boolean;
  isError: boolean;
  error?: unknown;
  onClose: () => void;
  /** "Invoice" or "Bill" — the first column's header. */
  documentLabel: string;
}

export function AgingDrillDown({
  partyName,
  bucketLabel,
  cellTotal,
  documents,
  isLoading,
  isError,
  error,
  onClose,
  documentLabel,
}: AgingDrillDownProps) {
  return (
    <section
      className="space-y-3 rounded-lg border border-border p-4"
      aria-label={`${partyName}, ${bucketLabel}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-foreground">
            {partyName} — {bucketLabel}
          </h2>
          {/* N-05: a figure in isolation keeps its symbol. */}
          <p className="mt-0.5 text-sm tabular-nums text-muted-foreground">
            {formatMoney(cellTotal)} across {documents?.length ?? 0}{' '}
            {documents?.length === 1
              ? documentLabel.toLowerCase()
              : `${documentLabel.toLowerCase()}s`}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close this breakdown">
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={
          <div className="space-y-2" role="status" aria-label="Loading the documents behind this">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        }
      >
        {documents && documents.length > 0 && (
          <Table
            frozenFirstColumn
            caption={`Every ${documentLabel.toLowerCase()} making up ${partyName}'s ${bucketLabel} balance.`}
          >
            <TableHeader>
              <TableRow>
                <TableHead>{documentLabel}</TableHead>
                <TableHead>Due</TableHead>
                <TableHead numeric>Total</TableHead>
                <TableHead numeric>Still owed</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {documents.map((document) => (
                <TableRow key={document.id}>
                  <TableCell>
                    <Link to={document.href} className="font-medium hover:underline">
                      {document.reference}
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatStatementDate(document.dueDate)}
                  </TableCell>
                  <TableCell numeric>{formatMoney(document.totalAmount)}</TableCell>
                  <TableCell numeric>{formatMoney(document.outstandingAmount)}</TableCell>
                  <TableCell>
                    <DueStatusBadge status={document.status} overdue={document.overdue} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </QueryBoundary>
    </section>
  );
}

import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Archive, Plus, Printer, Receipt as ReceiptIcon } from 'lucide-react';
import { useArchiveInvoice, useClient, useDeal, useInvoice } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.js';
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
import { DueStatusBadge } from '@/components/due-tracking/due-status-badge.js';
import { RecordReceiptDialog } from '@/components/clients/record-receipt-dialog.js';
import { InvoicePrintView } from '@/components/clients/invoice-print-view.js';
import { DocumentList } from '@/components/documents/document-list.js';
import { useNotify } from '@/providers';

function DetailSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Invoice">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

export function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const notify = useNotify();
  const { data: invoice, isLoading, isError, error } = useInvoice(id);
  const client = useClient(invoice?.clientId);
  const deal = useDeal(invoice?.dealId ?? undefined);
  const archiveMutation = useArchiveInvoice();

  const [recordReceiptOpen, setRecordReceiptOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);

  function handleArchive() {
    if (!invoice) return;
    archiveMutation.mutate(invoice.id, {
      onSuccess: () => {
        setArchiveConfirmOpen(false);
        notify.notifySuccess('Archived', `${invoice.invoiceNumber} is now archived.`);
      },
    });
  }

  return (
    <div className="space-y-6 p-6 print:p-0">
      <Button asChild variant="ghost" size="sm" className="-ml-2 print:hidden">
        <Link
          to={
            invoice?.dealId
              ? `/deals/${invoice.dealId}`
              : invoice
                ? `/clients/${invoice.clientId}`
                : '/clients'
          }
        >
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back
        </Link>
      </Button>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<DetailSkeleton />}
      >
        {invoice && (
          <div className="space-y-6 print:hidden" data-testid="invoice-interactive-view">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-semibold text-foreground">{invoice.invoiceNumber}</h1>
                  <DueStatusBadge status={invoice.status} overdue={invoice.overdue} />
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  Issued {new Date(invoice.issueDate).toLocaleDateString()} — due{' '}
                  {new Date(invoice.dueDate).toLocaleDateString()} (BR-10)
                  {deal.data && (
                    <>
                      {' · '}
                      <Link to={`/deals/${deal.data.id}`} className="hover:underline">
                        {deal.data.title}
                      </Link>
                    </>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => window.print()}>
                  <Printer className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  Print
                </Button>
                {invoice.status !== 'PAID' && !invoice.archivedAt && (
                  <Button size="sm" onClick={() => setRecordReceiptOpen(true)}>
                    <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Record Receipt
                  </Button>
                )}
                {!invoice.archivedAt && (
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => setArchiveConfirmOpen(true)}
                  >
                    <Archive className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Archive
                  </Button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <StatCard label="Subtotal" value={formatMoney(invoice.subtotal)} />
              <StatCard
                label={invoice.vatExempt ? 'VAT (exempt)' : 'VAT (5%)'}
                value={formatMoney(invoice.vatAmount)}
              />
              <StatCard label="Total" value={formatMoney(invoice.totalAmount)} />
              <StatCard label="Outstanding" value={formatMoney(invoice.outstandingAmount)} />
            </div>
            <p className="text-sm text-muted-foreground">
              {invoice.paymentPercentage.toFixed(0)}% paid
            </p>
            {invoice.vatExempt && invoice.vatExemptReason && (
              <p className="text-sm text-muted-foreground">
                VAT exemption reason: {invoice.vatExemptReason}
              </p>
            )}

            <div className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground">Lines</h2>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Description</TableHead>
                    <TableHead>Qty</TableHead>
                    <TableHead>Unit Price</TableHead>
                    <TableHead>Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoice.lines.map((line) => (
                    <TableRow key={line.id}>
                      <TableCell>{line.description}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {line.quantity ?? '—'}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {line.unitPrice ? formatMoney(line.unitPrice) : '—'}
                      </TableCell>
                      <TableCell>{formatMoney(line.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground">Receipts</h2>
              {invoice.receipts.length === 0 ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <ReceiptIcon className="h-4 w-4" aria-hidden="true" />
                  No receipts recorded yet.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Method</TableHead>
                      <TableHead>Note</TableHead>
                      <TableHead>Journal Entry</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {invoice.receipts.map((receipt) => (
                      <TableRow key={receipt.id}>
                        <TableCell>{new Date(receipt.receivedDate).toLocaleDateString()}</TableCell>
                        <TableCell>{formatMoney(receipt.amount)}</TableCell>
                        <TableCell className="text-muted-foreground">
                          {receipt.method ?? '—'}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {receipt.note ?? '—'}
                        </TableCell>
                        <TableCell>
                          <Link
                            to={`/journal/${receipt.journalEntryId}`}
                            className="text-sm text-muted-foreground hover:underline"
                          >
                            View entry
                          </Link>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>

            <div className="print:hidden">
              <DocumentList entityType="invoice" entityId={invoice.id} />
            </div>
          </div>
        )}
        {invoice && <InvoicePrintView invoice={invoice} client={client.data} deal={deal.data} />}
      </QueryBoundary>

      {invoice && (
        <>
          <RecordReceiptDialog
            invoiceId={invoice.id}
            outstandingAmount={formatMoney(invoice.outstandingAmount)}
            open={recordReceiptOpen}
            onOpenChange={setRecordReceiptOpen}
          />
          <ConfirmDialog
            open={archiveConfirmOpen}
            onOpenChange={(open) => {
              setArchiveConfirmOpen(open);
              if (!open) archiveMutation.reset();
            }}
            title="Archive this invoice?"
            description={
              `${invoice.invoiceNumber} will no longer appear as active Client Due, but every ` +
              'past line and receipt stays exactly as it is, permanently (DL-01 soft-delete).' +
              (archiveMutation.isError
                ? ` ${
                    archiveMutation.error instanceof Error
                      ? archiveMutation.error.message
                      : 'Could not archive this invoice.'
                  }`
                : '')
            }
            confirmLabel="Archive invoice"
            destructive
            loading={archiveMutation.isPending}
            onConfirm={handleArchive}
          />
        </>
      )}
    </div>
  );
}

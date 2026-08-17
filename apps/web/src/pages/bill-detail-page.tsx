import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Archive, CreditCard, Plus } from 'lucide-react';
import { useArchiveBill, useBill } from '@/query';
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
import { formatMoney, formatMoneyPlain } from '@/lib/format-money.js';
import { formatStatementDate } from '@/components/statements/statement-format.js';
import { DueStatusBadge } from '@/components/due-tracking/due-status-badge.js';
import { RecordPaymentDialog } from '@/components/vendors/record-payment-dialog.js';
import { DocumentList } from '@/components/documents/document-list.js';
import { useNotify } from '@/providers';

function DetailSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Bill">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

export function BillDetailPage() {
  const { id } = useParams<{ id: string }>();
  const notify = useNotify();
  const { data: bill, isLoading, isError, error } = useBill(id);
  const archiveMutation = useArchiveBill();

  const [recordPaymentOpen, setRecordPaymentOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);

  function handleArchive() {
    if (!bill) return;
    archiveMutation.mutate(bill.id, {
      onSuccess: () => {
        setArchiveConfirmOpen(false);
        notify.notifySuccess('Archived', `${bill.billNumber} is now archived.`);
      },
    });
  }

  return (
    <div className="space-y-6 p-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to={bill ? `/vendors/${bill.vendorId}` : '/vendors'}>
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
        {bill && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-semibold text-foreground">{bill.billNumber}</h1>
                  <DueStatusBadge status={bill.status} overdue={bill.overdue} />
                </div>
                {/* §7.3: `17 Sep 2026` in prose and tables alike, never a
                    locale-dependent `9/17/2026`. */}
                <p className="mt-1 text-sm text-muted-foreground">
                  Billed {formatStatementDate(bill.billDate)} — due{' '}
                  {formatStatementDate(bill.dueDate)}
                  {bill.vendorReferenceNumber && (
                    <> · Vendor reference: {bill.vendorReferenceNumber}</>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {bill.status !== 'PAID' && !bill.archivedAt && (
                  <Button size="sm" onClick={() => setRecordPaymentOpen(true)}>
                    <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Record Payment
                  </Button>
                )}
                {!bill.archivedAt && (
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

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <StatCard label="Subtotal" value={formatMoney(bill.subtotal)} />
              <StatCard label="Total" value={formatMoney(bill.totalAmount)} />
              <StatCard label="Outstanding" value={formatMoney(bill.outstandingAmount)} />
            </div>

            <div className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground">Lines</h2>
              <Table caption={`What ${bill.billNumber} is for.`}>
                <TableHeader>
                  <TableRow>
                    <TableHead>Description</TableHead>
                    {/* N-01/N-02 + N-05: right-aligned tabular figures
                        under a header that carries the currency. */}
                    <TableHead numeric>Amount (৳)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {bill.lines.map((line) => (
                    <TableRow key={line.id}>
                      <TableCell>{line.description}</TableCell>
                      <TableCell numeric>{formatMoneyPlain(line.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground">Payments</h2>
              {bill.payments.length === 0 ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <CreditCard className="h-4 w-4" aria-hidden="true" />
                  No payments recorded yet.
                </p>
              ) : (
                <Table caption={`Every payment made against ${bill.billNumber}.`}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead numeric>Amount (৳)</TableHead>
                      <TableHead>Details</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bill.payments.map((payment) => (
                      <TableRow key={payment.id}>
                        <TableCell>{formatStatementDate(payment.paidDate)}</TableCell>
                        <TableCell numeric>{formatMoneyPlain(payment.amount)}</TableCell>
                        <TableCell>
                          <Link
                            to={`/journal/${payment.journalEntryId}`}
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

            <DocumentList entityType="bill" entityId={bill.id} />
          </div>
        )}
      </QueryBoundary>

      {bill && (
        <>
          <RecordPaymentDialog
            billId={bill.id}
            outstandingAmount={formatMoney(bill.outstandingAmount)}
            open={recordPaymentOpen}
            onOpenChange={setRecordPaymentOpen}
          />
          <ConfirmDialog
            open={archiveConfirmOpen}
            onOpenChange={(open) => {
              setArchiveConfirmOpen(open);
              if (!open) archiveMutation.reset();
            }}
            title="Archive this bill?"
            description={
              `${bill.billNumber} will no longer appear as active Vendor Due, but every past ` +
              'line and payment stays exactly as it is, permanently.' +
              (archiveMutation.isError
                ? ` ${
                    archiveMutation.error instanceof Error
                      ? archiveMutation.error.message
                      : 'Could not archive this bill.'
                  }`
                : '')
            }
            confirmLabel="Archive bill"
            destructive
            loading={archiveMutation.isPending}
            onConfirm={handleArchive}
          />
        </>
      )}
    </div>
  );
}

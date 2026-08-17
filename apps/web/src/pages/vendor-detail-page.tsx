import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Archive, FileText, Plus, ScrollText } from 'lucide-react';
import { useArchiveVendor, useBills, useVendor, useVendorDueReport } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.js';
import { EmptyState } from '@/components/empty-state.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatMoney, formatMoneyPlain, NOT_MEANINGFUL } from '@/lib/format-money.js';
import { formatStatementDate } from '@/components/statements/statement-format.js';
import { StatCard } from '@/components/stat-card.js';
import { CreateBillDialog } from '@/components/vendors/create-bill-dialog.js';
import { DueStatusBadge } from '@/components/due-tracking/due-status-badge.js';
import { DocumentList } from '@/components/documents/document-list.js';
import { useNotify } from '@/providers';

function DetailSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Vendor">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

export function VendorDetailPage() {
  const { id } = useParams<{ id: string }>();
  const notify = useNotify();
  const { data: vendor, isLoading, isError, error } = useVendor(id);
  const bills = useBills({ vendorId: id });
  const archiveMutation = useArchiveVendor();

  const [createBillOpen, setCreateBillOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);

  function handleArchive() {
    if (!vendor) return;
    archiveMutation.mutate(vendor.id, {
      onSuccess: () => {
        setArchiveConfirmOpen(false);
        notify.notifySuccess('Archived', `${vendor.name} is now archived.`);
      },
    });
  }

  const hasAnyBills = (bills.data?.length ?? 0) > 0;

  /** A6: read, never summed here. `GET /vendor-due` totals each vendor's
   * outstanding bills server-side in `Prisma.Decimal`; adding the bill
   * rows up in the browser would put a float total beside the exact
   * strings it was built from. `undefined` renders "not meaningful"
   * rather than a zero that would claim nothing is owed (N-07). */
  const vendorDue = useVendorDueReport();
  const totalOutstanding = vendorDue.data?.vendors.find(
    (row) => row.vendor.id === vendor?.id,
  )?.totalDue;

  return (
    <div className="space-y-6 p-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to="/vendors">
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to Vendors
        </Link>
      </Button>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<DetailSkeleton />}
      >
        {vendor && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-xl font-semibold text-foreground">{vendor.name}</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  {vendor.contactInfo ?? 'No contact info on file'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {/* FR-84 — the document you check a supplier's own
                    statement against. */}
                <Button asChild size="sm" variant="outline">
                  <Link to={`/vendors/${vendor.id}/statement`}>
                    <ScrollText className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Statement
                  </Link>
                </Button>
                <Button size="sm" onClick={() => setCreateBillOpen(true)}>
                  <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  New Bill
                </Button>
                {!vendor.archivedAt && (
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
              <StatCard
                label="Outstanding"
                value={
                  totalOutstanding === undefined ? NOT_MEANINGFUL : formatMoney(totalOutstanding)
                }
              />
              <StatCard label="Bills" value={String(bills.data?.length ?? 0)} />
            </div>

            <QueryBoundary isLoading={bills.isLoading} isError={bills.isError} error={bills.error}>
              {!hasAnyBills && (
                <EmptyState
                  icon={FileText}
                  title="No bills yet"
                  description="Create a bill to start tracking Vendor Due for this vendor."
                  actionLabel="New Bill"
                  onAction={() => setCreateBillOpen(true)}
                />
              )}
              {hasAnyBills && bills.data && (
                <Table
                  frozenFirstColumn
                  caption={`Every bill from ${vendor.name}, and what is still owed on each.`}
                >
                  <TableHeader>
                    <TableRow>
                      <TableHead>Bill</TableHead>
                      <TableHead>Reference</TableHead>
                      <TableHead>Due</TableHead>
                      {/* N-01/N-02: money right-aligned with tabular
                          figures, and N-05 puts the currency in the header
                          so the rows below can drop the symbol. */}
                      <TableHead numeric>Total (৳)</TableHead>
                      <TableHead numeric>Outstanding (৳)</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bills.data.map((bill) => (
                      <TableRow key={bill.id}>
                        <TableCell>
                          <Link to={`/bills/${bill.id}`} className="font-medium hover:underline">
                            {bill.billNumber}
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

            <DocumentList entityType="vendor" entityId={vendor.id} />
          </div>
        )}
      </QueryBoundary>

      {vendor && (
        <>
          <CreateBillDialog
            vendorId={vendor.id}
            open={createBillOpen}
            onOpenChange={setCreateBillOpen}
          />
          <ConfirmDialog
            open={archiveConfirmOpen}
            onOpenChange={(open) => {
              setArchiveConfirmOpen(open);
              if (!open) archiveMutation.reset();
            }}
            title="Archive this vendor?"
            description={
              `${vendor.name} will no longer appear as a pick for new bills, but every past ` +
              'bill and payment stay exactly as they are, permanently.' +
              (archiveMutation.isError
                ? ` ${
                    archiveMutation.error instanceof Error
                      ? archiveMutation.error.message
                      : 'Could not archive this vendor.'
                  }`
                : '')
            }
            confirmLabel="Archive vendor"
            destructive
            loading={archiveMutation.isPending}
            onConfirm={handleArchive}
          />
        </>
      )}
    </div>
  );
}

import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Archive, FileText, Plus } from 'lucide-react';
import { useArchiveClient, useClient, useInvoices } from '@/query';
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
import { formatMoney } from '@/lib/format-money.js';
import { CreateInvoiceDialog } from '@/components/clients/create-invoice-dialog.js';
import { InvoiceStatusBadge } from '@/components/clients/invoice-status-badge.js';
import { useNotify } from '@/providers';

function DetailSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Client">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

export function ClientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const notify = useNotify();
  const { data: client, isLoading, isError, error } = useClient(id);
  const invoices = useInvoices({ clientId: id });
  const archiveMutation = useArchiveClient();

  const [createInvoiceOpen, setCreateInvoiceOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);

  function handleArchive() {
    if (!client) return;
    archiveMutation.mutate(client.id, {
      onSuccess: () => {
        setArchiveConfirmOpen(false);
        notify.notifySuccess('Archived', `${client.name} is now archived.`);
      },
    });
  }

  const hasAnyInvoices = (invoices.data?.length ?? 0) > 0;

  return (
    <div className="space-y-6 p-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to="/clients">
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to Clients
        </Link>
      </Button>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<DetailSkeleton />}
      >
        {client && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-xl font-semibold text-foreground">{client.name}</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  {client.contactInfo ?? 'No contact info on file'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" onClick={() => setCreateInvoiceOpen(true)}>
                  <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  New Invoice
                </Button>
                {!client.archivedAt && (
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

            <QueryBoundary
              isLoading={invoices.isLoading}
              isError={invoices.isError}
              error={invoices.error}
            >
              {!hasAnyInvoices && (
                <EmptyState
                  icon={FileText}
                  title="No invoices yet"
                  description="Create an invoice to start tracking Client Due for this client."
                  actionLabel="New Invoice"
                  onAction={() => setCreateInvoiceOpen(true)}
                />
              )}
              {hasAnyInvoices && invoices.data && (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Invoice</TableHead>
                      <TableHead>Due</TableHead>
                      <TableHead>Total</TableHead>
                      <TableHead>Outstanding</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {invoices.data.map((invoice) => (
                      <TableRow key={invoice.id}>
                        <TableCell>
                          <Link
                            to={`/invoices/${invoice.id}`}
                            className="font-medium hover:underline"
                          >
                            {invoice.invoiceNumber}
                          </Link>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {new Date(invoice.dueDate).toLocaleDateString()}
                        </TableCell>
                        <TableCell>{formatMoney(invoice.totalAmount)}</TableCell>
                        <TableCell>{formatMoney(invoice.outstandingAmount)}</TableCell>
                        <TableCell>
                          <InvoiceStatusBadge status={invoice.status} overdue={invoice.overdue} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </QueryBoundary>
          </div>
        )}
      </QueryBoundary>

      {client && (
        <>
          <CreateInvoiceDialog
            clientId={client.id}
            open={createInvoiceOpen}
            onOpenChange={setCreateInvoiceOpen}
          />
          <ConfirmDialog
            open={archiveConfirmOpen}
            onOpenChange={(open) => {
              setArchiveConfirmOpen(open);
              if (!open) archiveMutation.reset();
            }}
            title="Archive this client?"
            description={
              `${client.name} will no longer appear as a pick for new invoices, but every past ` +
              'invoice and receipt stay exactly as they are, permanently (DL-01 soft-delete).' +
              (archiveMutation.isError
                ? ` ${
                    archiveMutation.error instanceof Error
                      ? archiveMutation.error.message
                      : 'Could not archive this client.'
                  }`
                : '')
            }
            confirmLabel="Archive client"
            destructive
            loading={archiveMutation.isPending}
            onConfirm={handleArchive}
          />
        </>
      )}
    </div>
  );
}

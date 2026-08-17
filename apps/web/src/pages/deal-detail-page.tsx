import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Archive, CheckCircle2, FileText, Plus } from 'lucide-react';
import { useArchiveDeal, useClient, useDeal, useInvoices, useMarkDealCompleted } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { Badge } from '@/components/ui/badge.js';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.js';
import { EmptyState } from '@/components/empty-state.js';
import { StatCard } from '@/components/stat-card.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatMoney, formatMoneyPlain, formatPercent } from '@/lib/format-money.js';
import { formatStatementDate } from '@/components/statements/statement-format.js';
import { DueStatusBadge } from '@/components/due-tracking/due-status-badge.js';
import { CreateInvoiceDialog } from '@/components/clients/create-invoice-dialog.js';
import { DocumentList } from '@/components/documents/document-list.js';
import { useNotify } from '@/providers';

function DetailSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Deal">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

const STATUS_VARIANT: Record<string, 'outline' | 'secondary' | 'destructive'> = {
  DRAFT: 'outline',
  ACTIVE: 'outline',
  COMPLETED: 'secondary',
  CANCELLED: 'destructive',
};

/** A Deal is the business agreement/project a Client's Invoices belong to
 * (founder decision 2026-08-09: "One Client -> Many Deals -> Many
 * Invoices"). This is where a founder actually creates a new Invoice —
 * never from the Client page directly. */
export function DealDetailPage() {
  const { id } = useParams<{ id: string }>();
  const notify = useNotify();
  const { data: deal, isLoading, isError, error } = useDeal(id);
  const client = useClient(deal?.clientId);
  const invoices = useInvoices({ dealId: id });
  const archiveMutation = useArchiveDeal();
  const completeMutation = useMarkDealCompleted();

  const [createInvoiceOpen, setCreateInvoiceOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);

  function handleArchive() {
    if (!deal) return;
    archiveMutation.mutate(deal.id, {
      onSuccess: () => {
        setArchiveConfirmOpen(false);
        notify.notifySuccess('Archived', `"${deal.title}" is now archived.`);
      },
    });
  }

  function handleComplete() {
    if (!deal) return;
    completeMutation.mutate(deal.id, {
      onSuccess: () => notify.notifySuccess('Deal completed', `"${deal.title}" is complete.`),
    });
  }

  const hasAnyInvoices = (invoices.data?.length ?? 0) > 0;
  const canInvoice = deal && !deal.archivedAt && deal.status !== 'CANCELLED';

  return (
    <div className="space-y-6 p-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to={deal ? `/clients/${deal.clientId}` : '/clients'}>
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to {client.data?.name ?? 'Client'}
        </Link>
      </Button>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<DetailSkeleton />}
      >
        {deal && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-semibold text-foreground">{deal.title}</h1>
                  <Badge variant={STATUS_VARIANT[deal.status]}>{deal.status}</Badge>
                  {deal.archivedAt && <Badge variant="secondary">Archived</Badge>}
                </div>
                {deal.description && (
                  <p className="mt-1 text-sm text-muted-foreground">{deal.description}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {canInvoice && (
                  <Button size="sm" onClick={() => setCreateInvoiceOpen(true)}>
                    <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    New Invoice
                  </Button>
                )}
                {!deal.archivedAt && deal.status !== 'COMPLETED' && deal.status !== 'CANCELLED' && (
                  <Button variant="outline" size="sm" onClick={handleComplete}>
                    <CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Mark Completed
                  </Button>
                )}
                {!deal.archivedAt && (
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
              <StatCard label="Total Contract Value" value={formatMoney(deal.totalValue)} />
              {/* §7.3: `17 Sep 2026`, not a locale-dependent `9/17/2026`. */}
              <StatCard label="Start Date" value={formatStatementDate(deal.startDate)} />
              <StatCard
                label="Expected Delivery"
                value={
                  deal.expectedDeliveryDate ? formatStatementDate(deal.expectedDeliveryDate) : '—'
                }
              />
              <StatCard label="Payment Terms" value={deal.paymentTerms ?? '—'} />
            </div>

            {deal.deliverables && (
              <div className="space-y-1">
                <h2 className="text-sm font-medium text-foreground">Deliverables</h2>
                <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                  {deal.deliverables}
                </p>
              </div>
            )}
            {deal.includedFeatures && (
              <div className="space-y-1">
                <h2 className="text-sm font-medium text-foreground">Included features</h2>
                <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                  {deal.includedFeatures}
                </p>
              </div>
            )}
            {deal.notes && (
              <div className="space-y-1">
                <h2 className="text-sm font-medium text-foreground">Notes</h2>
                <p className="whitespace-pre-wrap text-sm text-muted-foreground">{deal.notes}</p>
              </div>
            )}

            <div className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground">Invoices</h2>
              <QueryBoundary
                isLoading={invoices.isLoading}
                isError={invoices.isError}
                error={invoices.error}
              >
                {!hasAnyInvoices && (
                  <EmptyState
                    icon={FileText}
                    title="No invoices yet"
                    description="Create the first invoice for this deal."
                    actionLabel={canInvoice ? 'New Invoice' : undefined}
                    onAction={canInvoice ? () => setCreateInvoiceOpen(true) : undefined}
                  />
                )}
                {hasAnyInvoices && invoices.data && (
                  <Table
                    frozenFirstColumn
                    caption={`Every invoice raised against "${deal.title}", and what is still owed on each.`}
                  >
                    <TableHeader>
                      <TableRow>
                        <TableHead>Invoice</TableHead>
                        <TableHead>Due</TableHead>
                        {/* N-01/N-02 + N-05 — the currency is stated once,
                            in the header, and the rows keep their digits
                            aligned under it. */}
                        <TableHead numeric>Total (৳)</TableHead>
                        <TableHead numeric>Paid %</TableHead>
                        <TableHead numeric>Outstanding (৳)</TableHead>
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
                            {formatStatementDate(invoice.dueDate)}
                          </TableCell>
                          <TableCell numeric>{formatMoneyPlain(invoice.totalAmount)}</TableCell>
                          {/* N-06: one decimal, always. `toFixed(0)`
                              rendered `50%` beside a `33.3%` that came
                              from the same column, and the moment two
                              rows disagree about their decimal the digits
                              stop lining up — which is the whole point of
                              the tabular figures around them. */}
                          <TableCell numeric>{formatPercent(invoice.paymentPercentage)}</TableCell>
                          <TableCell numeric>
                            {formatMoneyPlain(invoice.outstandingAmount)}
                          </TableCell>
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

            <DocumentList entityType="deal" entityId={deal.id} />
          </div>
        )}
      </QueryBoundary>

      {deal && (
        <>
          <CreateInvoiceDialog
            clientId={deal.clientId}
            dealId={deal.id}
            open={createInvoiceOpen}
            onOpenChange={setCreateInvoiceOpen}
          />
          <ConfirmDialog
            open={archiveConfirmOpen}
            onOpenChange={(open) => {
              setArchiveConfirmOpen(open);
              if (!open) archiveMutation.reset();
            }}
            title="Archive this deal?"
            description={
              `"${deal.title}" will no longer appear as a pick for new invoices, but every past ` +
              'invoice stays exactly as it is, permanently (soft-delete).' +
              (archiveMutation.isError
                ? ` ${
                    archiveMutation.error instanceof Error
                      ? archiveMutation.error.message
                      : 'Could not archive this deal.'
                  }`
                : '')
            }
            confirmLabel="Archive deal"
            destructive
            loading={archiveMutation.isPending}
            onConfirm={handleArchive}
          />
        </>
      )}
    </div>
  );
}

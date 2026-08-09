import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Archive, Briefcase, Pencil, Plus } from 'lucide-react';
import { useArchiveClient, useClient, useClientActivity, useDeals, useInvoices } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { Badge } from '@/components/ui/badge.js';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.js';
import { EmptyState } from '@/components/empty-state.js';
import { StatCard } from '@/components/stat-card.js';
import { formatMoney } from '@/lib/format-money.js';
import { CreateDealDialog } from '@/components/clients/create-deal-dialog.js';
import { EditClientProfileDialog } from '@/components/clients/edit-client-profile-dialog.js';
import { EntityTagPicker } from '@/components/tags/entity-tag-picker.js';
import { useNotify } from '@/providers';

function DetailSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Client">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

const DEAL_STATUS_VARIANT: Record<string, 'outline' | 'secondary' | 'destructive'> = {
  DRAFT: 'outline',
  ACTIVE: 'outline',
  COMPLETED: 'secondary',
  CANCELLED: 'destructive',
};

export function ClientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const notify = useNotify();
  const { data: client, isLoading, isError, error } = useClient(id);
  const deals = useDeals({ clientId: id });
  const invoices = useInvoices({ clientId: id });
  const activity = useClientActivity(id);
  const archiveMutation = useArchiveClient();

  const [createDealOpen, setCreateDealOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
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

  const totalOutstanding = (invoices.data ?? []).reduce(
    (sum, invoice) => sum + Number(invoice.outstandingAmount),
    0,
  );
  const hasAnyDeals = (deals.data?.length ?? 0) > 0;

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
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-semibold text-foreground">{client.name}</h1>
                  {client.archivedAt && <Badge variant="secondary">Archived</Badge>}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {client.companyName ?? 'No company name on file'}
                  {client.id && (
                    <span className="ml-2 text-xs text-muted-foreground">ID: {client.id}</span>
                  )}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {[client.phone, client.email, client.address].filter(Boolean).join(' · ') ||
                    'No contact details on file'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditProfileOpen(true)}>
                  <Pencil className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  Edit Profile
                </Button>
                <Button size="sm" onClick={() => setCreateDealOpen(true)}>
                  <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  New Deal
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

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <StatCard label="Outstanding" value={formatMoney(totalOutstanding.toFixed(2))} />
              <StatCard label="Deals" value={String(deals.data?.length ?? 0)} />
              <StatCard label="Invoices" value={String(invoices.data?.length ?? 0)} />
            </div>

            {client.notes && (
              <div className="space-y-1">
                <h2 className="text-sm font-medium text-foreground">Notes</h2>
                <p className="whitespace-pre-wrap text-sm text-muted-foreground">{client.notes}</p>
              </div>
            )}

            <div className="space-y-1.5">
              <h2 className="text-sm font-medium text-foreground">Tags</h2>
              <EntityTagPicker entityType="client" entityId={client.id} />
            </div>

            <div className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground">Deals</h2>
              <QueryBoundary
                isLoading={deals.isLoading}
                isError={deals.isError}
                error={deals.error}
              >
                {!hasAnyDeals && (
                  <EmptyState
                    icon={Briefcase}
                    title="No deals yet"
                    description="Create a deal to start invoicing this client."
                    actionLabel="New Deal"
                    onAction={() => setCreateDealOpen(true)}
                  />
                )}
                {hasAnyDeals && deals.data && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {deals.data.map((deal) => (
                      <Link
                        key={deal.id}
                        to={`/deals/${deal.id}`}
                        className="rounded-lg border border-border p-4 transition-colors hover:border-foreground/30"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-foreground">{deal.title}</span>
                          <Badge variant={DEAL_STATUS_VARIANT[deal.status]}>{deal.status}</Badge>
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {formatMoney(deal.totalValue)}
                        </p>
                      </Link>
                    ))}
                  </div>
                )}
              </QueryBoundary>
            </div>

            <div className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground">Activity</h2>
              <QueryBoundary
                isLoading={activity.isLoading}
                isError={activity.isError}
                error={activity.error}
              >
                {activity.data && activity.data.length === 0 && (
                  <p className="text-sm text-muted-foreground">Nothing has happened yet.</p>
                )}
                {activity.data && activity.data.length > 0 && (
                  <ul className="space-y-3">
                    {activity.data.map((item, index) => (
                      <li key={`${item.type}-${index}`} className="flex gap-3 text-sm">
                        <span className="mt-0.5 shrink-0 text-xs text-muted-foreground">
                          {new Date(item.occurredAt).toLocaleDateString()}
                        </span>
                        <span className="text-foreground">{item.summary}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </QueryBoundary>
            </div>

            <div className="space-y-1.5">
              <h2 className="text-sm font-medium text-foreground">Documents</h2>
              <p className="text-sm text-muted-foreground">
                Coming later — the Documents Vault module isn't built yet.
              </p>
            </div>
          </div>
        )}
      </QueryBoundary>

      {client && (
        <>
          <CreateDealDialog
            clientId={client.id}
            open={createDealOpen}
            onOpenChange={setCreateDealOpen}
          />
          <EditClientProfileDialog
            client={client}
            open={editProfileOpen}
            onOpenChange={setEditProfileOpen}
          />
          <ConfirmDialog
            open={archiveConfirmOpen}
            onOpenChange={(open) => {
              setArchiveConfirmOpen(open);
              if (!open) archiveMutation.reset();
            }}
            title="Archive this client?"
            description={
              `${client.name} will no longer appear as a pick for new deals, but every past deal, ` +
              'invoice, and receipt stays exactly as it is, permanently (DL-01 soft-delete).' +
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

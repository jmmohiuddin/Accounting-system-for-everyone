import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Archive, Briefcase, FileText, Pencil, Plus } from 'lucide-react';
import {
  useArchiveClient,
  useClient,
  useClientActivity,
  useClientDueReport,
  useDeals,
  useInvoices,
} from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { Badge } from '@/components/ui/badge.js';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.js';
import { EmptyState } from '@/components/empty-state.js';
import { StatCard } from '@/components/stat-card.js';
import { formatMoney, NOT_MEANINGFUL } from '@/lib/format-money.js';
import { formatStatementDate } from '@/components/statements/statement-format.js';
import { CreateDealDialog } from '@/components/clients/create-deal-dialog.js';
import { EditClientProfileDialog } from '@/components/clients/edit-client-profile-dialog.js';
import { EntityTagPicker } from '@/components/tags/entity-tag-picker.js';
import { DocumentList } from '@/components/documents/document-list.js';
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

  /**
   * ── Principle A6: the client formats, it never calculates ─────────────
   *
   * This figure used to be `invoices.reduce((sum, i) => sum + Number(
   * i.outstandingAmount), 0).toFixed(2)` — the browser adding up money, in
   * IEEE-754 floats, from strings the API had deliberately kept exact
   * (Architecture §31: every monetary value crosses the boundary as a
   * string precisely so nothing does this to it). Two invoices of
   * `0.1` + `0.2` is the textbook demonstration; a real book of several
   * hundred is the same failure without the tidy example.
   *
   * The API already computes it. `GET /client-due` returns a `totalDue`
   * per client, summed server-side in `Prisma.Decimal`, and is the same
   * number the Client Due report shows — so the figure on this page and
   * the figure on that one can no longer disagree, which they could
   * before.
   *
   * A dedicated `GET /clients/:id/due` would be cheaper than pulling the
   * whole company report to read one row, and it is filed as a gap. It is
   * not a correctness issue: the row read here is the row that endpoint
   * would return.
   *
   * `undefined` — the report has not arrived, or this client is not in it
   * — renders "not meaningful" rather than `৳ 0.00` (N-07/FR-164). A zero
   * would be a claim that nothing is owed, and that is a different fact
   * from "we do not know yet".
   */
  const clientDue = useClientDueReport();
  const totalOutstanding = clientDue.data?.clients.find(
    (row) => row.client.id === client?.id,
  )?.totalDue;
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
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {[client.phone, client.email, client.address].filter(Boolean).join(' · ') ||
                    'No contact details on file'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {/* FR-76. The document a customer asks for when they
                    dispute a balance, reachable from the balance itself. */}
                <Button asChild size="sm" variant="outline">
                  <Link to={`/clients/${client.id}/statement`}>
                    <FileText className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Statement
                  </Link>
                </Button>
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
              <StatCard
                label="Outstanding"
                value={
                  totalOutstanding === undefined ? NOT_MEANINGFUL : formatMoney(totalOutstanding)
                }
              />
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
                        {/* N-01: a money figure carries tabular numerals
                            even outside a table — these cards sit in a
                            grid and their figures line up column-wise. */}
                        <p className="mt-1 text-sm tabular-nums text-muted-foreground">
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
                        {/* §7.3: `17 Sep 2026`. `toLocaleDateString()`
                            renders `9/17/2026` under the test locale and
                            something else again per reader — an accounting
                            date is never ambiguous about which number is
                            the month. */}
                        <span className="mt-0.5 shrink-0 text-xs text-muted-foreground">
                          {formatStatementDate(item.occurredAt)}
                        </span>
                        <span className="text-foreground">{item.summary}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </QueryBoundary>
            </div>

            <DocumentList entityType="client" entityId={client.id} />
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
              'invoice, and receipt stays exactly as it is, permanently.' +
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

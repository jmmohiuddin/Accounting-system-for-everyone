import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Archive, History, RefreshCw } from 'lucide-react';
import type { RecurringCycle } from '@nfos/shared';
import { useArchiveSubscription, useSubscription, useVendor } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { Badge } from '@/components/ui/badge.js';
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
import { MarkRenewedDialog } from '@/components/subscriptions/mark-renewed-dialog.js';
import { useNotify } from '@/providers';

const CYCLE_LABELS: Record<RecurringCycle, string> = {
  MONTHLY: 'Monthly',
  QUARTERLY: 'Quarterly',
  YEARLY: 'Yearly',
};

function DetailSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Subscription">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

export function SubscriptionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const notify = useNotify();
  const { data: subscription, isLoading, isError, error } = useSubscription(id);
  const vendor = useVendor(subscription?.vendorId ?? undefined);
  const archiveMutation = useArchiveSubscription();

  const [renewOpen, setRenewOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);

  function handleArchive() {
    if (!subscription) return;
    archiveMutation.mutate(subscription.id, {
      onSuccess: () => {
        setArchiveConfirmOpen(false);
        notify.notifySuccess('Archived', `${subscription.name} is now archived.`);
      },
    });
  }

  return (
    <div className="space-y-6 p-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to="/subscriptions">
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to Subscriptions
        </Link>
      </Button>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<DetailSkeleton />}
      >
        {subscription && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-semibold text-foreground">{subscription.name}</h1>
                  {subscription.archivedAt && <Badge variant="secondary">Archived</Badge>}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {CYCLE_LABELS[subscription.cycle]}
                  {vendor.data && <> · {vendor.data.name}</>}
                  {' · next renewal '}
                  {new Date(subscription.nextRenewalDate).toLocaleDateString()}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {!subscription.archivedAt && (
                  <Button size="sm" onClick={() => setRenewOpen(true)}>
                    <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Mark as Renewed
                  </Button>
                )}
                {!subscription.archivedAt && (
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
              <StatCard label="Registered Amount" value={formatMoney(subscription.amount)} />
              <StatCard
                label="Next Renewal"
                value={new Date(subscription.nextRenewalDate).toLocaleDateString()}
              />
            </div>

            <div className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground">Renewal History</h2>
              {subscription.renewals.length === 0 ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <History className="h-4 w-4" aria-hidden="true" />
                  No renewals recorded yet.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Period</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Journal Entry</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {subscription.renewals.map((renewal) => (
                      <TableRow key={renewal.id}>
                        <TableCell>{new Date(renewal.renewalDate).toLocaleDateString()}</TableCell>
                        <TableCell>{formatMoney(renewal.amount)}</TableCell>
                        <TableCell>
                          <Link
                            to={`/journal/${renewal.journalEntryId}`}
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
          </div>
        )}
      </QueryBoundary>

      {subscription && (
        <>
          <MarkRenewedDialog
            subscriptionId={subscription.id}
            subscriptionName={subscription.name}
            registeredAmount={formatMoney(subscription.amount)}
            open={renewOpen}
            onOpenChange={setRenewOpen}
          />
          <ConfirmDialog
            open={archiveConfirmOpen}
            onOpenChange={(open) => {
              setArchiveConfirmOpen(open);
              if (!open) archiveMutation.reset();
            }}
            title="Archive this subscription?"
            description={
              `${subscription.name} will no longer appear in the active register, but its ` +
              'renewal history stays exactly as it is, permanently (DL-01 soft-delete).' +
              (archiveMutation.isError
                ? ` ${
                    archiveMutation.error instanceof Error
                      ? archiveMutation.error.message
                      : 'Could not archive this subscription.'
                  }`
                : '')
            }
            confirmLabel="Archive subscription"
            destructive
            loading={archiveMutation.isPending}
            onConfirm={handleArchive}
          />
        </>
      )}
    </div>
  );
}

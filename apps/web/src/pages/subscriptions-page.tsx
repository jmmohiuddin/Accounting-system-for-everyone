import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Repeat, Plus } from 'lucide-react';
import type { RecurringCycle } from '@nfos/shared';
import { useSubscriptions, useVendors } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { EmptyState } from '@/components/empty-state.js';
import { Select } from '@/components/ui/select.js';
import { Label } from '@/components/ui/label.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatMoney } from '@/lib/format-money.js';
import { CreateSubscriptionDialog } from '@/components/subscriptions/create-subscription-dialog.js';
import { SubscriptionStatusBadge } from '@/components/subscriptions/subscription-status-badge.js';
import { useMode } from '@/mode';

const CYCLE_LABELS: Record<RecurringCycle, string> = {
  MONTHLY: 'Monthly',
  QUARTERLY: 'Quarterly',
  YEARLY: 'Yearly',
};

function SubscriptionsSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Subscriptions">
      {Array.from({ length: 4 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

/**
 * Subscriptions & Renewals Register (Architecture §15, founder decisions
 * 2026-07-30) — the canonical workflow for recurring expenses. "Due Soon"
 * and "Lapsed" are computed live on the frontend from `nextRenewalDate`
 * and the reminder window Policy value the list endpoint already returns
 * alongside it; nothing here is a stored status.
 */
export function SubscriptionsPage() {
  const { isAccounting } = useMode();
  const [vendorId, setVendorId] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const { data, isLoading, isError, error } = useSubscriptions({
    vendorId: vendorId || undefined,
  });
  const vendors = useVendors(false);
  const vendorNameById = new Map((vendors.data ?? []).map((v) => [v.id, v.name]));

  const items = data?.items ?? [];
  const hasAnySubscriptions = items.length > 0;
  const hasActiveFilters = Boolean(vendorId);

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Subscriptions</h1>
          {/* Same rule, two readers (V-01): "posts to the ledger" is two
              Tier 1 terms in five words, and what it tells an owner is
              simply that nothing is recorded until they mark the renewal. */}
          <p className="text-sm text-muted-foreground">
            {isAccounting
              ? 'Register once, then Mark as Renewed each cycle — the only way a subscription posts to the ledger.'
              : 'Register once, then Mark as Renewed each cycle — nothing is recorded until you do.'}
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Register Subscription
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="subscription-vendor-filter">Vendor</Label>
          <Select
            id="subscription-vendor-filter"
            value={vendorId}
            onChange={(e) => setVendorId(e.target.value)}
          >
            <option value="">All vendors</option>
            {(vendors.data ?? []).map((vendor) => (
              <option key={vendor.id} value={vendor.id}>
                {vendor.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<SubscriptionsSkeleton />}
      >
        {!hasAnySubscriptions && !hasActiveFilters && (
          <EmptyState
            icon={Repeat}
            title="No subscriptions yet"
            description="Register a subscription to start tracking its renewals."
            actionLabel="Register Subscription"
            onAction={() => setCreateOpen(true)}
          />
        )}
        {!hasAnySubscriptions && hasActiveFilters && (
          <p className="text-sm text-muted-foreground">No subscriptions match this filter.</p>
        )}
        {hasAnySubscriptions && data && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Vendor</TableHead>
                <TableHead>Cycle</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Next Renewal</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((subscription) => (
                <TableRow key={subscription.id}>
                  <TableCell>
                    <Link
                      to={`/subscriptions/${subscription.id}`}
                      className="font-medium hover:underline"
                    >
                      {subscription.name}
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {subscription.vendorId
                      ? (vendorNameById.get(subscription.vendorId) ?? '—')
                      : '—'}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {CYCLE_LABELS[subscription.cycle]}
                  </TableCell>
                  <TableCell>{formatMoney(subscription.amount)}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {new Date(subscription.nextRenewalDate).toLocaleDateString()}
                  </TableCell>
                  <TableCell>
                    <SubscriptionStatusBadge
                      nextRenewalDate={subscription.nextRenewalDate}
                      reminderWindowDays={data.reminderWindowDays}
                      archivedAt={subscription.archivedAt}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </QueryBoundary>

      <CreateSubscriptionDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}

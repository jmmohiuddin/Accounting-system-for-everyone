import { useMemo, useState } from 'react';
import { Landmark, Plus } from 'lucide-react';
import type { AccountSummaryDto } from '@nfos/shared';
import { useAccounts } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { EmptyState } from '@/components/empty-state.js';
import { AccountTable } from '@/components/chart-of-accounts/account-table.js';
import { AccountFormDialog } from '@/components/chart-of-accounts/account-form-dialog.js';
import { AccountRetirementDialog } from '@/components/chart-of-accounts/account-retirement-dialog.js';
import {
  AccountFilters,
  DEFAULT_ACCOUNT_FILTERS,
  type AccountFilterValues,
} from '@/components/chart-of-accounts/account-filters.js';

function ChartOfAccountsSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Chart of Accounts">
      {Array.from({ length: 8 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

/**
 * The Chart of Accounts — master data, and now editable (FR-10, FR-12,
 * FR-13, FR-14).
 *
 * This page was read-only, and its own comment said the chart was "seeded,
 * not managed by founders through this UI". That stopped being true when
 * audit finding AUD-26 was closed: the service grew create, update, archive
 * and unarchive, a server-side next-code suggestion, contra pairing and
 * per-account statement placement, all tested, and none of it was reachable
 * by anyone.
 *
 * Accounting mode only, and gated at the route rather than here (V-01a and
 * `mode/navigation.ts`): the screen leads with account codes, which Tier 1
 * bans outright, and DD-01 settles it — Simple mode sees categories, and
 * the account behind one is available on tap through the learning layer.
 *
 * Still a flat table. The DTO carries `parentAccountId` and this page can
 * now set it, but the backend's list is flat and a tree assembled in the
 * browser would be a hierarchy the ledger does not return. Each row names
 * its own parent instead, which is the same fact without the invention.
 */
export function ChartOfAccountsPage() {
  const { data, isLoading, isError, error } = useAccounts();
  const [filters, setFilters] = useState<AccountFilterValues>(DEFAULT_ACCOUNT_FILTERS);
  const [formOpen, setFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<AccountSummaryDto | null>(null);
  const [retirementTarget, setRetirementTarget] = useState<{
    account: AccountSummaryDto;
    intent: 'retire' | 'restore';
  } | null>(null);

  const filtered = useMemo(() => {
    if (!data) return [];
    const search = filters.search.trim().toLowerCase();
    return data.filter((account) => {
      if (
        search &&
        !account.name.toLowerCase().includes(search) &&
        !account.code.toLowerCase().includes(search)
      ) {
        return false;
      }
      if (filters.type && account.type !== filters.type) return false;
      if (filters.status === 'active' && account.archivedAt) return false;
      if (filters.status === 'archived' && !account.archivedAt) return false;
      return true;
    });
  }, [data, filters]);

  const hasAnyAccounts = (data?.length ?? 0) > 0;

  function openCreate() {
    setEditTarget(null);
    setFormOpen(true);
  }

  function openEdit(account: AccountSummaryDto) {
    setEditTarget(account);
    setFormOpen(true);
  }

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Chart of Accounts</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            The ledger&apos;s master list of accounts every journal entry posts against.
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Add account
        </Button>
      </div>

      {hasAnyAccounts && <AccountFilters value={filters} onChange={setFilters} />}

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<ChartOfAccountsSkeleton />}
      >
        {!hasAnyAccounts && (
          <EmptyState
            icon={Landmark}
            title="No accounts found"
            description="The Chart of Accounts is empty."
            actionLabel="Add account"
            onAction={openCreate}
          />
        )}
        {hasAnyAccounts && filtered.length === 0 && (
          <EmptyState
            icon={Landmark}
            title="No accounts match these filters"
            description="Try clearing a filter or searching for a different name or code."
          />
        )}
        {filtered.length > 0 && (
          <AccountTable
            accounts={filtered}
            directory={data ?? []}
            onEdit={openEdit}
            onArchive={(account) => setRetirementTarget({ account, intent: 'retire' })}
            onUnarchive={(account) => setRetirementTarget({ account, intent: 'restore' })}
          />
        )}
      </QueryBoundary>

      <AccountFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        account={editTarget}
        accounts={data ?? []}
      />

      {retirementTarget && (
        <AccountRetirementDialog
          account={retirementTarget.account}
          intent={retirementTarget.intent}
          open
          onOpenChange={(open) => {
            if (!open) setRetirementTarget(null);
          }}
        />
      )}
    </div>
  );
}

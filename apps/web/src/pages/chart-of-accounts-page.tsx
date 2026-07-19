import { useMemo, useState } from 'react';
import { Landmark } from 'lucide-react';
import { useAccounts } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { EmptyState } from '@/components/empty-state.js';
import { AccountTable } from '@/components/chart-of-accounts/account-table.js';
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
 * Read-only master data: no create/edit/archive here (the Chart of Accounts
 * is seeded, not managed by founders through this UI). The backend's account
 * list has no hierarchy field to represent — this stays a flat, filterable
 * table rather than inventing a tree that doesn't exist in the ledger.
 */
export function ChartOfAccountsPage() {
  const { data, isLoading, isError, error } = useAccounts();
  const [filters, setFilters] = useState<AccountFilterValues>(DEFAULT_ACCOUNT_FILTERS);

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

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Chart of Accounts</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          The ledger&apos;s master list of accounts every journal entry posts against.
        </p>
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
          />
        )}
        {hasAnyAccounts && filtered.length === 0 && (
          <EmptyState
            icon={Landmark}
            title="No accounts match these filters"
            description="Try clearing a filter or searching for a different name or code."
          />
        )}
        {filtered.length > 0 && <AccountTable accounts={filtered} />}
      </QueryBoundary>
    </div>
  );
}

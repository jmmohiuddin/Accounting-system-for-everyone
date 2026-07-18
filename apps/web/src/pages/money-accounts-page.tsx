import { useMemo, useState } from 'react';
import { Plus, Wallet } from 'lucide-react';
import { useMoneyAccounts } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { EmptyState } from '@/components/empty-state.js';
import { MoneyAccountTable } from '@/components/money-accounts/money-account-table.js';
import {
  MoneyAccountFilters,
  DEFAULT_MONEY_ACCOUNT_FILTERS,
  type MoneyAccountFilterValues,
} from '@/components/money-accounts/money-account-filters.js';
import { CreateMoneyAccountDialog } from '@/components/money-accounts/create-money-account-dialog.js';

function MoneyAccountsSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Money Accounts">
      {Array.from({ length: 4 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

export function MoneyAccountsPage() {
  const { data, isLoading, isError, error } = useMoneyAccounts(true);
  const [filters, setFilters] = useState<MoneyAccountFilterValues>(DEFAULT_MONEY_ACCOUNT_FILTERS);
  const [createOpen, setCreateOpen] = useState(false);

  const filtered = useMemo(() => {
    if (!data) return [];
    const search = filters.search.trim().toLowerCase();
    return data.filter((account) => {
      if (search && !account.name.toLowerCase().includes(search)) return false;
      if (filters.type && account.type !== filters.type) return false;
      if (filters.status === 'active' && account.archivedAt) return false;
      if (filters.status === 'archived' && !account.archivedAt) return false;
      return true;
    });
  }, [data, filters]);

  const hasAnyAccounts = (data?.length ?? 0) > 0;

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold text-foreground">Money Accounts</h1>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          New Account
        </Button>
      </div>

      {hasAnyAccounts && <MoneyAccountFilters value={filters} onChange={setFilters} />}

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<MoneyAccountsSkeleton />}
      >
        {!hasAnyAccounts && (
          <EmptyState
            icon={Wallet}
            title="No money accounts yet"
            description="Add a bank account, mobile wallet, or cash location to start tracking where the company's money actually lives."
            actionLabel="New Account"
            onAction={() => setCreateOpen(true)}
          />
        )}
        {hasAnyAccounts && filtered.length === 0 && (
          <EmptyState
            icon={Wallet}
            title="No accounts match these filters"
            description="Try clearing a filter or searching for a different name."
          />
        )}
        {filtered.length > 0 && <MoneyAccountTable accounts={filtered} />}
      </QueryBoundary>

      <CreateMoneyAccountDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}

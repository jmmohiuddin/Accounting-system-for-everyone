import { Wallet } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import type { MoneySnapshotDto } from '@nfos/shared';
import { StatCard } from '@/components/stat-card.js';
import { EmptyState } from '@/components/empty-state.js';
import { formatMoney } from '@/lib/format-money.js';
import { MONEY_ACCOUNT_TYPE_ICON } from '@/lib/money-account-type.js';

/**
 * Money Snapshot widget (Architecture §28.1) — Total Liquid, Total Assets,
 * Total Net Worth, plus a per-location breakdown. Pure presentation: every
 * figure here is exactly what `/dashboard`'s `moneySnapshot` already
 * computed (Balance Engine / Financial Calculation Service) — this
 * component sums nothing, derives nothing.
 */
export function MoneySnapshotWidget({ snapshot }: { snapshot: MoneySnapshotDto }) {
  const navigate = useNavigate();
  return (
    <section aria-labelledby="money-snapshot-heading" className="space-y-4">
      <h2 id="money-snapshot-heading" className="text-lg font-semibold text-foreground">
        Money Snapshot
      </h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="What I Actually Own" value={formatMoney(snapshot.totalNetWorth)} />
        <StatCard label="Liquid (Money Locations)" value={formatMoney(snapshot.totalLiquid)} />
        <StatCard label="Company Assets" value={formatMoney(snapshot.totalAssets)} />
      </div>

      {snapshot.moneyLocations.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="No money accounts yet"
          description="Add a bank, wallet, or cash account to start tracking where the company's money actually lives."
          actionLabel="Add Money Account"
          onAction={() => navigate('/money-accounts')}
        />
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border" role="list">
          {snapshot.moneyLocations.map((location) => {
            const Icon = MONEY_ACCOUNT_TYPE_ICON[location.type];
            return (
              <li key={location.moneyAccountId}>
                <Link
                  to={`/money-accounts/${location.moneyAccountId}`}
                  className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <span className="flex items-center gap-2 text-sm text-foreground">
                    <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    {location.name}
                  </span>
                  <span className="tabular-nums text-sm font-medium text-foreground">
                    {formatMoney(location.balance)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAccount, useFounder, useTrialBalance } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { StatCard } from '@/components/stat-card.js';
import { Button } from '@/components/ui/button.js';
import { Badge } from '@/components/ui/badge.js';
import { formatMoney } from '@/lib/format-money.js';
import {
  ACCOUNT_TYPE_LABEL,
  EQUITY_SUBTYPE_LABEL,
  accountTypeBadgeVariant,
} from '@/lib/account-type.js';
import { AccountStatusBadge } from '@/components/chart-of-accounts/status-badge.js';

function DetailSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading account">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

const ZERO = '0.00';

/**
 * Entirely read-only: the Chart of Accounts has no create/edit/archive flow
 * here. The debit/credit balance shown is the backend's own Trial Balance
 * report line for this account code — never summed or derived in React.
 */
export function AccountDetailPage() {
  const { code } = useParams<{ code: string }>();
  const { data: account, isLoading, isError, error } = useAccount(code);
  const { data: founder } = useFounder(account?.founderId ?? undefined);
  const trialBalance = useTrialBalance();

  const balanceLine = trialBalance.data?.lines.find((line) => line.accountCode === code);

  return (
    <div className="space-y-6 p-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to="/chart-of-accounts">
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to Chart of Accounts
        </Link>
      </Button>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<DetailSkeleton />}
      >
        {account && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-semibold text-foreground">{account.name}</h1>
                  <AccountStatusBadge archivedAt={account.archivedAt} />
                </div>
                <p className="mt-1 font-mono text-sm text-muted-foreground">{account.code}</p>
              </div>

              <Button asChild variant="outline" size="sm">
                <Link to={`/journal?accountId=${account.id}`}>View in Journal</Link>
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={accountTypeBadgeVariant(account.type)}>
                {ACCOUNT_TYPE_LABEL[account.type]}
              </Badge>
              {account.equitySubtype && (
                <Badge variant="outline">{EQUITY_SUBTYPE_LABEL[account.equitySubtype]}</Badge>
              )}
              {founder && <Badge variant="outline">{founder.name}</Badge>}
            </div>

            <QueryBoundary
              isLoading={trialBalance.isLoading}
              isError={trialBalance.isError}
              error={trialBalance.error}
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <StatCard
                  label="Debit Balance"
                  value={
                    balanceLine && balanceLine.debitBalance !== ZERO
                      ? formatMoney(balanceLine.debitBalance)
                      : formatMoney(ZERO)
                  }
                />
                <StatCard
                  label="Credit Balance"
                  value={
                    balanceLine && balanceLine.creditBalance !== ZERO
                      ? formatMoney(balanceLine.creditBalance)
                      : formatMoney(ZERO)
                  }
                />
              </div>
            </QueryBoundary>
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}

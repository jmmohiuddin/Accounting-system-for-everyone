import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Archive, Pencil } from 'lucide-react';
import { useMoneyAccount, useTimeline, useArchiveMoneyAccount } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { StatCard } from '@/components/stat-card.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.js';
import { formatMoney } from '@/lib/format-money.js';
import { MONEY_ACCOUNT_TYPE_ICON, MONEY_ACCOUNT_TYPE_LABEL } from '@/lib/money-account-type.js';
import { MoneyAccountStatusBadge } from '@/components/money-accounts/status-badge.js';
import { RenameMoneyAccountDialog } from '@/components/money-accounts/rename-money-account-dialog.js';
import { MoneyAccountActivity } from '@/components/money-accounts/money-account-activity.js';
import { useNotify } from '@/providers';

const ACTIVITY_LIMIT = 5;

function DetailSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Money Account">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

export function MoneyAccountDetailPage() {
  const { id } = useParams<{ id: string }>();
  const notify = useNotify();
  const { data: account, isLoading, isError, error } = useMoneyAccount(id);
  const timeline = useTimeline({ moneyAccountId: id, limit: ACTIVITY_LIMIT });
  const archiveMutation = useArchiveMoneyAccount();

  const [renameOpen, setRenameOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);

  function handleArchive() {
    if (!account) return;
    archiveMutation.mutate(account.id, {
      onSuccess: () => {
        setArchiveConfirmOpen(false);
        notify.notifySuccess('Archived', `${account.name} is now archived.`);
      },
    });
  }

  return (
    <div className="space-y-6 p-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to="/money-accounts">
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to Money Accounts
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
                  {(() => {
                    const Icon = MONEY_ACCOUNT_TYPE_ICON[account.type];
                    return <Icon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />;
                  })()}
                  <h1 className="text-xl font-semibold text-foreground">{account.name}</h1>
                  <MoneyAccountStatusBadge archivedAt={account.archivedAt} />
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {MONEY_ACCOUNT_TYPE_LABEL[account.type]}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link to={`/journal?moneyAccountId=${account.id}`}>View in Journal</Link>
                </Button>
                <Button variant="outline" size="sm" onClick={() => setRenameOpen(true)}>
                  <Pencil className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  Rename
                </Button>
                {!account.archivedAt && (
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

            <StatCard label="Current Balance" value={formatMoney(account.balance)} />

            <QueryBoundary
              isLoading={timeline.isLoading}
              isError={timeline.isError}
              error={timeline.error}
            >
              {timeline.data && (
                <MoneyAccountActivity moneyAccountId={account.id} entries={timeline.data.items} />
              )}
            </QueryBoundary>
          </div>
        )}
      </QueryBoundary>

      {account && (
        <>
          <RenameMoneyAccountDialog
            account={account}
            open={renameOpen}
            onOpenChange={setRenameOpen}
          />
          <ConfirmDialog
            open={archiveConfirmOpen}
            onOpenChange={(open) => {
              setArchiveConfirmOpen(open);
              if (!open) archiveMutation.reset();
            }}
            title="Archive this account?"
            description={
              `${account.name} will no longer appear as a destination for new postings, but every ` +
              'past journal entry and its history stay exactly as they are, permanently (DL-01 ' +
              'soft-delete).' +
              (archiveMutation.isError
                ? ` ${
                    archiveMutation.error instanceof Error
                      ? archiveMutation.error.message
                      : 'Could not archive this account.'
                  }`
                : '')
            }
            confirmLabel="Archive account"
            destructive
            loading={archiveMutation.isPending}
            onConfirm={handleArchive}
          />
        </>
      )}
    </div>
  );
}

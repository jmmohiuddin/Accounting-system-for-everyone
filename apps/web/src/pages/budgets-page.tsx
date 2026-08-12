import { useState } from 'react';
import { Plus, Wallet } from 'lucide-react';
import type { BudgetDto } from '@nfos/shared';
import { useArchiveBudget, useBudgets } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { EmptyState } from '@/components/empty-state.js';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.js';
import { BudgetTable } from '@/components/budgets/budget-table.js';
import { CreateBudgetDialog } from '@/components/budgets/create-budget-dialog.js';
import { EditBudgetDialog } from '@/components/budgets/edit-budget-dialog.js';
import { useNotify } from '@/providers';
import { firstOfCurrentMonthIso } from '@/lib/current-month.js';

function BudgetsSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Budgets">
      {Array.from({ length: 4 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

/**
 * Budgets (Architecture §16, founder decision 2026-08-10). One page that
 * is both the Register and the Budget-vs-Actual view — no separate report
 * page. A Budget never posts to the ledger and never blocks a posting
 * (EX-07: "nudge, don't block"); 90%/100% are fixed, non-configurable
 * thresholds.
 */
export function BudgetsPage() {
  const [month, setMonth] = useState(() => firstOfCurrentMonthIso().slice(0, 7));
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<BudgetDto | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<BudgetDto | null>(null);

  const { data, isLoading, isError, error } = useBudgets({ month });
  const archiveMutation = useArchiveBudget();
  const notify = useNotify();

  const hasAnyBudgets = (data?.length ?? 0) > 0;

  function handleConfirmArchive() {
    if (!archiveTarget) return;
    archiveMutation.mutate(archiveTarget.id, {
      onSuccess: () => {
        notify.notifySuccess('Budget archived', `${archiveTarget.categoryAccountName} removed.`);
        setArchiveTarget(null);
      },
    });
  }

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Budgets</h1>
          <p className="text-sm text-muted-foreground">
            A monthly spending limit per expense category — a nudge, never a block.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          New Budget
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="budget-month-filter">Month</Label>
          <Input
            id="budget-month-filter"
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </div>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<BudgetsSkeleton />}
      >
        {!hasAnyBudgets && (
          <EmptyState
            icon={Wallet}
            title="No budgets for this month"
            description="Set a spending limit for an expense category to start tracking it against actual spend."
            actionLabel="New Budget"
            onAction={() => setCreateOpen(true)}
          />
        )}
        {hasAnyBudgets && data && (
          <BudgetTable budgets={data} onEdit={setEditTarget} onArchive={setArchiveTarget} />
        )}
      </QueryBoundary>

      <CreateBudgetDialog open={createOpen} onOpenChange={setCreateOpen} />

      {editTarget && (
        <EditBudgetDialog
          budget={editTarget}
          open={editTarget !== null}
          onOpenChange={(open) => {
            if (!open) setEditTarget(null);
          }}
        />
      )}

      <ConfirmDialog
        open={archiveTarget !== null}
        onOpenChange={(open) => {
          if (!open) setArchiveTarget(null);
        }}
        title="Archive this Budget?"
        description={
          archiveTarget
            ? `"${archiveTarget.categoryAccountName}" for this month will no longer appear in the register.`
            : ''
        }
        confirmLabel="Archive"
        destructive
        onConfirm={handleConfirmArchive}
        loading={archiveMutation.isPending}
      />
    </div>
  );
}

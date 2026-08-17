import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, PiggyBank } from 'lucide-react';
import type { MoneyDepositDto } from '@nfos/shared';
import { useMoneyDeposits, useFounders } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { EmptyState } from '@/components/empty-state.js';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatMoney } from '@/lib/format-money.js';
import { moneyDepositReasonLabel } from '@/lib/money-deposit-reason.js';
import { AddMoneyDialog } from '@/components/money-deposits/add-money-dialog.js';
import { EntryConfirmationDialog } from '@/components/journal/entry-confirmation-dialog.js';
import { DocumentList } from '@/components/documents/document-list.js';

function MoneyDepositsSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Money Added">
      {Array.from({ length: 4 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

/**
 * Money Deposit register — "Add Money to an Account" (founder direction
 * 2026-08-12). Every entry posts through the existing Journal/Transaction
 * Engine to the GL account its reason maps to (Owner Money -> the
 * founder's own Capital account, Client Payment -> Project Revenue,
 * Other Income -> Other Income, Loan -> Loans from Founders) — a founder
 * never picks an account directly. No per-record detail page, same
 * precedent as Office Expenses: proof/documents open as a dialog per row.
 */
export function MoneyDepositsPage() {
  const { data, isLoading, isError, error } = useMoneyDeposits();
  const { data: founders } = useFounders();
  const [createOpen, setCreateOpen] = useState(false);
  /** The entry a just-completed action posted, while its plain-language
   * confirmation is on screen. Null means nothing to confirm. */
  const [confirmingEntryId, setConfirmingEntryId] = useState<string | null>(null);
  const [documentsTarget, setDocumentsTarget] = useState<MoneyDepositDto | null>(null);
  const hasAnyDeposits = (data?.length ?? 0) > 0;

  function founderName(id: string | null): string {
    if (!id) return '—';
    return founders?.find((f) => f.id === id)?.name ?? '—';
  }

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Money Added</h1>
          <p className="text-sm text-muted-foreground">
            Money coming into an account from anywhere other than an invoice payment — owner money,
            a loan, or other income. Everything you record here goes into a Money Location straight
            away.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Add Money
        </Button>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<MoneyDepositsSkeleton />}
      >
        {!hasAnyDeposits && (
          <EmptyState
            icon={PiggyBank}
            title="No money added yet"
            description="Record owner money, a loan, or other income coming into an account."
            actionLabel="Add Money"
            onAction={() => setCreateOpen(true)}
          />
        )}
        {hasAnyDeposits && data && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Founder</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Note</TableHead>
                <TableHead>Details</TableHead>
                <TableHead className="text-right">Documents</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((deposit) => (
                <TableRow key={deposit.id}>
                  <TableCell>{new Date(deposit.date).toLocaleDateString()}</TableCell>
                  <TableCell className="font-medium">
                    {moneyDepositReasonLabel(deposit.reason)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {founderName(deposit.relatedFounderId)}
                  </TableCell>
                  <TableCell>{formatMoney(deposit.amount)}</TableCell>
                  <TableCell className="text-muted-foreground">{deposit.note ?? '—'}</TableCell>
                  <TableCell>
                    <Link
                      to={`/journal/${deposit.journalEntryId}`}
                      className="text-sm text-muted-foreground hover:underline"
                    >
                      View entry
                    </Link>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="outline" size="sm" onClick={() => setDocumentsTarget(deposit)}>
                      Documents
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </QueryBoundary>

      <AddMoneyDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onPosted={setConfirmingEntryId}
      />

      {/* What adding that money actually did (FR-32). */}
      <EntryConfirmationDialog
        entryId={confirmingEntryId}
        onClose={() => setConfirmingEntryId(null)}
      />

      <Dialog
        open={documentsTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDocumentsTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {documentsTarget
                ? `Documents — ${moneyDepositReasonLabel(documentsTarget.reason)}`
                : 'Documents'}
            </DialogTitle>
          </DialogHeader>
          {documentsTarget && (
            <DocumentList entityType="money-deposit" entityId={documentsTarget.id} />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

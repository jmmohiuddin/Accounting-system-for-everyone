import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Receipt } from 'lucide-react';
import { useOfficeExpenses } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { EmptyState } from '@/components/empty-state.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatMoney } from '@/lib/format-money.js';
import { CreateOfficeExpenseDialog } from '@/components/office-expenses/create-office-expense-dialog.js';

function OfficeExpensesSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Office Expenses">
      {Array.from({ length: 4 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

/**
 * Office Expense Register (founder decision 2026-08-09) — a simple,
 * dedicated register for recurring office costs, posting through the
 * existing Journal/Transaction Engine to one fixed GL account. No file/
 * receipt upload in V1 (Documents Vault's job, deliberately deferred).
 */
export function OfficeExpensesPage() {
  const { data, isLoading, isError, error } = useOfficeExpenses();
  const [createOpen, setCreateOpen] = useState(false);
  const hasAnyExpenses = (data?.length ?? 0) > 0;

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Office Expenses</h1>
          <p className="text-sm text-muted-foreground">
            Recurring office costs — rent, internet, electricity, snacks, transport, stationery.
            Every entry posts a real journal entry.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          New Expense
        </Button>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<OfficeExpensesSkeleton />}
      >
        {!hasAnyExpenses && (
          <EmptyState
            icon={Receipt}
            title="No office expenses yet"
            description="Record a recurring cost — rent, internet, snacks, and the rest."
            actionLabel="New Expense"
            onAction={() => setCreateOpen(true)}
          />
        )}
        {hasAnyExpenses && data && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Responsible</TableHead>
                <TableHead>Journal Entry</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((expense) => (
                <TableRow key={expense.id}>
                  <TableCell>{new Date(expense.date).toLocaleDateString()}</TableCell>
                  <TableCell className="font-medium">{expense.category}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {expense.description ?? '—'}
                  </TableCell>
                  <TableCell>{formatMoney(expense.amount)}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {expense.responsiblePerson}
                  </TableCell>
                  <TableCell>
                    <Link
                      to={`/journal/${expense.journalEntryId}`}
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
      </QueryBoundary>

      <CreateOfficeExpenseDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}

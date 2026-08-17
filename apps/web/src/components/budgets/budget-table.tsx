import type { BudgetDto, BudgetStatus } from '@nfos/shared';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatMoney, formatPercent } from '@/lib/format-money.js';
import { cn } from '@/lib/utils.js';

export interface BudgetTableProps {
  budgets: BudgetDto[];
  onEdit: (budget: BudgetDto) => void;
  onArchive: (budget: BudgetDto) => void;
}

const STATUS_LABEL: Record<BudgetStatus, string> = {
  OK: 'On track',
  WARNING: 'Near limit',
  EXCEEDED: 'Over budget',
};

const STATUS_BADGE_VARIANT: Record<BudgetStatus, 'success' | 'warning' | 'destructive'> = {
  OK: 'success',
  WARNING: 'warning',
  EXCEEDED: 'destructive',
};

const STATUS_BAR_COLOR: Record<BudgetStatus, string> = {
  OK: 'bg-emerald-600 dark:bg-emerald-500',
  WARNING: 'bg-amber-500 dark:bg-amber-600',
  // The FILL token, not the ink one. `--destructive` is now the readable
  // text colour, and no single value clears both thresholds it would need
  // to (readable as text, and light enough for white text to sit on it).
  // This bar carries no text of its own, so the surface is what it wants.
  EXCEEDED: 'bg-destructive-surface',
};

/**
 * Register + Budget-vs-Actual in one table (founder decision 2026-08-10) —
 * no separate report page. `used`/`remaining`/`usedPercentage`/`status` all
 * come straight off the DTO, already computed server-side; nothing here
 * derives a financial figure.
 *
 * ── T-01 / N-01 / N-02: the money columns are right-aligned now ────────
 *
 * Four money columns sat left-aligned with no tabular figures, which is the
 * failure N-01 calls the single most common typographic mistake in
 * accounting software: the digits do not line up, so the eye cannot scan
 * the column, and comparing "Budget" against "Used" — the entire point of
 * this table — meant reading each pair one at a time.
 *
 * ── N-06: the percentage carries its decimal ───────────────────────────
 *
 * `usedPercentage` was interpolated raw, so `82` and `82.4` rendered with
 * different widths in the same column. That is not pedantry: mixed decimals
 * break the digit alignment N-01 exists to protect. `formatPercent` gives
 * one decimal every time, and it renders "not meaningful" rather than a
 * zero for a figure that could not be computed (N-07).
 */
export function BudgetTable({ budgets, onEdit, onArchive }: BudgetTableProps) {
  return (
    <Table
      caption="What you planned to spend this month, and what you have spent."
      summary="One row per category. Progress compares what has been spent against the budget for the month."
      frozenFirstColumn
    >
      <TableHeader>
        <TableRow>
          <TableHead>Category</TableHead>
          <TableHead numeric>Budget</TableHead>
          <TableHead numeric>Used</TableHead>
          <TableHead numeric>Remaining</TableHead>
          <TableHead numeric>Progress</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {budgets.map((budget) => (
          <TableRow key={budget.id}>
            <TableCell className="font-medium">{budget.categoryAccountName}</TableCell>
            <TableCell numeric>{formatMoney(budget.amount)}</TableCell>
            <TableCell numeric className="text-muted-foreground">
              {formatMoney(budget.used)}
            </TableCell>
            <TableCell numeric className="text-muted-foreground">
              {formatMoney(budget.remaining)}
            </TableCell>
            <TableCell numeric className="min-w-[140px]">
              <div className="flex items-center justify-end gap-2">
                {/* The bar is decoration — A-03/§17: an icon or a tint never
                    carries meaning on its own in a financial context. The
                    percentage beside it and the status word next to that are
                    what the reader acts on, and both survive a monochrome
                    printout. */}
                <div
                  className="h-2 w-24 shrink-0 overflow-hidden rounded-full bg-muted"
                  aria-hidden="true"
                >
                  <div
                    className={cn('h-full rounded-full', STATUS_BAR_COLOR[budget.status])}
                    style={{ width: `${Math.min(budget.usedPercentage, 100)}%` }}
                  />
                </div>
                <span className="tabular-nums text-xs text-muted-foreground">
                  {formatPercent(budget.usedPercentage)}
                </span>
              </div>
            </TableCell>
            <TableCell>
              <Badge variant={STATUS_BADGE_VARIANT[budget.status]}>
                {STATUS_LABEL[budget.status]}
              </Badge>
            </TableCell>
            <TableCell className="text-right">
              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => onEdit(budget)}>
                  Edit
                </Button>
                <Button variant="outline" size="sm" onClick={() => onArchive(budget)}>
                  Archive
                </Button>
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

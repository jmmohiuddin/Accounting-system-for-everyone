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
import { formatMoney } from '@/lib/format-money.js';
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
  EXCEEDED: 'bg-destructive',
};

/** Register + Budget-vs-Actual in one table (founder decision
 * 2026-08-10) — no separate report page. `used`/`remaining`/
 * `usedPercentage`/`status` all come straight off the DTO, already
 * computed server-side; nothing here derives a financial figure. */
export function BudgetTable({ budgets, onEdit, onArchive }: BudgetTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Category</TableHead>
          <TableHead>Budget</TableHead>
          <TableHead>Used</TableHead>
          <TableHead>Remaining</TableHead>
          <TableHead>Progress</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {budgets.map((budget) => (
          <TableRow key={budget.id}>
            <TableCell className="font-medium">{budget.categoryAccountName}</TableCell>
            <TableCell>{formatMoney(budget.amount)}</TableCell>
            <TableCell className="text-muted-foreground">{formatMoney(budget.used)}</TableCell>
            <TableCell className="text-muted-foreground">{formatMoney(budget.remaining)}</TableCell>
            <TableCell className="min-w-[120px]">
              <div className="flex items-center gap-2">
                <div className="h-2 w-24 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn('h-full rounded-full', STATUS_BAR_COLOR[budget.status])}
                    style={{ width: `${Math.min(budget.usedPercentage, 100)}%` }}
                  />
                </div>
                <span className="text-xs text-muted-foreground">{budget.usedPercentage}%</span>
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

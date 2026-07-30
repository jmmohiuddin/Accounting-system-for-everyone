import { Link } from 'react-router-dom';
import { CircleDollarSign, TrendingDown, TrendingUp } from 'lucide-react';
import type { ProfitAndLossDto } from '@nfos/shared';
import { StatCard } from '@/components/stat-card.js';
import { formatMoney } from '@/lib/format-money.js';

/**
 * "This month's income vs. expense" (Architecture §26, Daily glance) --
 * the SAME `ProfitAndLossDto` the full Profit & Loss report renders,
 * fetched via the identical `useProfitAndLoss` hook/endpoint with the
 * current month's start-to-today range (lib/current-month.ts). No
 * second calculation exists anywhere -- this widget only picks three
 * already-computed totals out of the same response.
 */
export function ThisMonthPnlWidget({ pnl }: { pnl: ProfitAndLossDto }) {
  const netIsProfit = !pnl.netProfit.startsWith('-');

  return (
    <section aria-labelledby="this-month-pnl-heading" className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 id="this-month-pnl-heading" className="text-lg font-semibold text-foreground">
          This Month
        </h2>
        <Link
          to="/reports/profit-and-loss"
          className="text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          View Profit & Loss
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Revenue" value={formatMoney(pnl.totalRevenue)} icon={TrendingUp} />
        <StatCard label="Expenses" value={formatMoney(pnl.totalExpense)} icon={TrendingDown} />
        <StatCard
          label="Net Profit"
          value={formatMoney(pnl.netProfit)}
          icon={CircleDollarSign}
          trend={{
            direction: netIsProfit ? 'up' : 'down',
            label: netIsProfit ? 'Profit this month' : 'Loss this month',
            isPositive: netIsProfit,
          }}
        />
      </div>
    </section>
  );
}

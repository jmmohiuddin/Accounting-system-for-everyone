import { Link } from 'react-router-dom';
import { CircleDollarSign, TrendingDown, TrendingUp } from 'lucide-react';
import type { ProfitAndLossDto } from '@nfos/shared';
import { StatCard } from '@/components/stat-card.js';
import { formatMoney } from '@/lib/format-money.js';

/**
 * "This month's income vs. expense" (Architecture §26, Daily glance) — the
 * SAME `ProfitAndLossDto` the full Profit & Loss report renders, fetched
 * through the identical `useProfitAndLoss` hook. No second calculation
 * exists anywhere: this widget picks already-computed totals out of the
 * response and formats them.
 *
 * ── C-01: profit is not green and loss is not red ──────────────────────
 *
 * This widget used to pass `isPositive` to `StatCard`, which paints the
 * trend line emerald for a profit and `--destructive` for a loss. A loss is
 * a fact, not an error. Colouring it red tells a founder they did something
 * wrong when they may simply have bought a van, and it was the one place on
 * the dashboard where the product editorialised about a number. The word
 * beside the figure carries the meaning instead (D6): the card says "Loss
 * this month", which survives a black-and-white printout and a reader who
 * cannot tell the two colours apart.
 *
 * ── FR-171: the prior period, and what is deliberately NOT here ────────
 *
 * A month's profit means little with nothing to compare it against, so the
 * previous month's figures sit beside this month's when the caller has
 * them.
 *
 * There is deliberately **no change column**. A change is
 * `thisMonth − lastMonth`, and that subtraction would be the client
 * deriving a financial figure — which A6 forbids, and which these values
 * are shaped to prevent: they are exact decimal strings, never parsed to a
 * float, precisely so no screen can quietly do arithmetic on them.
 * `ProfitAndLossDto` carries no comparative fields of its own (unlike
 * `StatementFigureDto`, which carries `variance` exactly so the server can
 * own that subtraction), so a real change column needs the P&L endpoint to
 * grow one. When it does, `formatSignedMoney` is the formatter for it —
 * explicit `+`/`−` on both directions, never parentheses, because a
 * parenthesised figure in a change column reads as a negative BALANCE
 * rather than a decrease (N-03a).
 *
 * **Gross profit (also FR-171) is absent because the data does not exist.**
 * Gross profit is revenue minus cost of goods sold, and `ProfitAndLossDto`
 * has no COGS line — the product has no inventory or cost layers yet, so
 * there is nothing to subtract. Rendering revenue minus total expenses
 * under the label "gross profit" would be a fabricated figure wearing a
 * respectable name, which is worse than its absence.
 */
export interface ThisMonthPnlWidgetProps {
  pnl: ProfitAndLossDto;
  /** The same statement for the previous month, when the caller has it. */
  previousPnl?: ProfitAndLossDto;
  /** Plain-language label for the comparative — "Last month", "vs. July". */
  previousLabel?: string;
}

export function ThisMonthPnlWidget({
  pnl,
  previousPnl,
  previousLabel = 'Last month',
}: ThisMonthPnlWidgetProps) {
  const netIsProfit = !pnl.netProfit.startsWith('-');

  return (
    <section aria-labelledby="this-month-pnl-heading" className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h2 id="this-month-pnl-heading" className="text-lg font-semibold text-foreground">
          This Month
        </h2>
        {/* Straight to the Income Statement. `/reports/profit-and-loss` is
            now a redirect here — following it still works, but sending a
            reader through a redirect on every click is an indirection with
            no purpose, and the redirect exists for old bookmarks. */}
        <Link
          to="/reports/income-statement"
          className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          See what you made
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {/* "Sales" and not "Revenue". `totalRevenue` is already NET of sales
            returns and discounts — both are REVENUE-typed accounts carrying
            negative movements, so they are inside this figure rather than
            beside it. Captioning it "Revenue" invited the reader to treat it
            as gross sales, which is the exact gross-versus-net ambiguity that
            retired the standalone Profit & Loss report. The Income Statement
            one click away breaks the same total into gross sales, the two
            deductions, and net sales. */}
        <StatCard
          label="Sales, after returns and discounts"
          value={formatMoney(pnl.totalRevenue)}
          icon={TrendingUp}
          trend={comparativeTrend(previousPnl?.totalRevenue, previousLabel)}
        />
        <StatCard
          label="Expenses"
          value={formatMoney(pnl.totalExpense)}
          icon={TrendingDown}
          trend={comparativeTrend(previousPnl?.totalExpense, previousLabel)}
        />
        <StatCard
          label="Net Profit"
          value={formatMoney(pnl.netProfit)}
          icon={CircleDollarSign}
          trend={
            comparativeTrend(previousPnl?.netProfit, previousLabel) ?? {
              // Nothing to compare against, so the trend line states the
              // plain fact instead. `isPositive` is deliberately not
              // passed — see C-01 above.
              direction: 'flat',
              label: netIsProfit ? 'Profit this month' : 'Loss this month',
            }
          }
        />
      </div>
    </section>
  );
}

/**
 * The prior period's own figure, stated rather than subtracted.
 * `direction` stays `flat` because an arrow is a claim about a delta, and
 * the delta is exactly what this component may not work out.
 */
function comparativeTrend(
  previousValue: string | undefined,
  previousLabel: string,
): { direction: 'flat'; label: string } | undefined {
  if (previousValue === undefined) return undefined;
  return { direction: 'flat', label: `${previousLabel}: ${formatMoney(previousValue)}` };
}

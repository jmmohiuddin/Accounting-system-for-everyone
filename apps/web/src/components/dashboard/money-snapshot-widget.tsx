import { Wallet } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import type { MoneySnapshotDto } from '@nfos/shared';
import { StatCard } from '@/components/stat-card.js';
import { EmptyState } from '@/components/empty-state.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { formatMoney } from '@/lib/format-money.js';
import { MONEY_ACCOUNT_TYPE_ICON } from '@/lib/money-account-type.js';

/**
 * Money Snapshot widget (Architecture §28.1, FR-174) — the founder's
 * position: what they own, what they owe, and what is left.
 *
 * Pure presentation: every figure is exactly what `/dashboard`'s
 * `moneySnapshot` already computed. This component sums nothing and
 * subtracts nothing (A6).
 *
 * ── What changed, and why the labels moved with the arithmetic ──────────
 *
 * "What I Actually Own" used to render `totalLiquid` plus the balance of
 * one fixed-asset account. It excluded receivables, loans, payables and
 * VAT payable and subtracted nothing, so it was always higher than the
 * Balance Sheet's equity for the same date — higher by exactly the debts
 * it ignored.
 *
 * The old card layout was part of the same mistake, not just decoration
 * around it: it set "Liquid" beside "Company Assets" as two figures a
 * reader would naturally add. Liquid is a COMPONENT of assets, so it now
 * sits with the per-location breakdown it belongs to, and the three
 * headline cards are the three figures that genuinely compose a position.
 *
 * ── T-07 / FR-178 ──────────────────────────────────────────────────────
 *
 * The figures open the statement they came from. A headline number with no
 * path to the entries behind it is a number the founder has to take on
 * trust, which is the one thing this product cannot ask of them.
 */
export function MoneySnapshotWidget({ snapshot }: { snapshot: MoneySnapshotDto }) {
  const navigate = useNavigate();
  return (
    <section aria-labelledby="money-snapshot-heading" className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h2 id="money-snapshot-heading" className="text-lg font-semibold text-foreground">
          Money Snapshot
        </h2>
        <Link
          to="/reports/balance-sheet"
          className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          See what you own &amp; owe
        </Link>
      </div>

      {/*
        The server derives these two independently — one by subtracting what
        you owe from what you own, one from the equity accounts — so a
        disagreement is reportable rather than impossible. C-03: a failed
        integrity check is the one place in the product where alarm is
        proportionate, and it must state WHAT failed rather than quietly
        pick the more plausible number.
      */}
      {!snapshot.positionTiesOut && (
        <Alert variant="destructive">
          <AlertTitle>These two figures don&apos;t agree</AlertTitle>
          <AlertDescription>
            What you own minus what you owe comes to {formatMoney(snapshot.totalNetWorth)}, but your
            share adds up to {formatMoney(snapshot.totalEquity)}. Every recorded entry balances by
            itself, so this can only mean the records were changed outside this app. Don&apos;t rely
            on the figures below until someone has checked that.
          </AlertDescription>
        </Alert>
      )}

      {/*
        The three labels are `TERMINOLOGY`'s own Simple-mode wording for
        assets, liabilities and equity, in the order that makes them read as
        the equation they are: what you own, minus what you owe, leaves
        what's left.

        The headline used to say "What I Actually Own", which is the
        product's term for a FOUNDER'S personal share — `founder-equity-
        widget` and `founder-settings-page` both use it that way, and the
        first of those renders directly below this one. The same phrase over
        two different figures on one screen is worse than an unfamiliar
        phrase over one, and the figure here is the company's, not a
        founder's.

        These are hard-coded rather than resolved through `useTerm()`, so
        Accounting mode sees the Simple wording too. That is the state this
        widget was already in — it just had wording of its own invention
        instead — and making the dashboard mode-aware is a change to more
        files than this one.
      */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="What you own" value={formatMoney(snapshot.totalAssets)} />
        <StatCard label="What you owe" value={formatMoney(snapshot.totalLiabilities)} />
        <StatCard label="What's left" value={formatMoney(snapshot.totalNetWorth)} />
      </div>

      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-4">
          <h3 className="text-sm font-semibold text-foreground">Where your money is</h3>
          {/* Stated as a part of the total above, so the two are never read
              as things to add together. */}
          <p className="text-sm tabular-nums text-muted-foreground">
            {formatMoney(snapshot.totalLiquid)} of that is cash you can spend today
          </p>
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
                    className="flex min-h-11 items-center justify-between gap-4 px-4 py-3 hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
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
      </div>
    </section>
  );
}

import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import type { DepreciationScheduleRowDto } from '@nfos/shared';
import {
  useAsset,
  useDepreciationSchedule,
  usePostDepreciationPeriod,
  usePostDueDepreciation,
} from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Button } from '@/components/ui/button.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { ScheduleTable, type ScheduleRow } from '@/components/ui/schedule-table.js';
import { StatCard } from '@/components/stat-card.js';
import { formatMoney } from '@/lib/format-money.js';
import { useNotify } from '@/providers';
import { useMode } from '@/mode';
import { ApiError } from '@/api';
import { ReviseDepreciationDialog } from '@/components/assets/revise-depreciation-dialog.js';
import { AccountingOnlyPanel } from './adjustments-page.js';

/**
 * FR-113 — "Depreciation schedule per asset, viewable in full BEFORE it
 * posts: per period, opening book value, depreciation, accumulated,
 * closing book value."
 *
 * ── Why this is its own page ───────────────────────────────────────────
 *
 * A 240-month patent is 240 rows. Folded into the asset detail page it
 * would either be truncated — which fails "in full" — or bury everything
 * else. Its own route also means the schedule has a URL, which is what a
 * founder sending an accountant "look at this" actually needs.
 *
 * ── Posted and scheduled must never be confusable ─────────────────────
 *
 * `ScheduleTable` (Document 8 §6.3) carries that distinction three ways at
 * once — a word, a rule, a weight — and is used here rather than a fourth
 * hand-rolled table for exactly that reason. A founder who reads next
 * March's depreciation as already booked closes the month on the wrong
 * number.
 *
 * A SKIPPED row is neither posted nor still coming: it is a period that
 * correctly produces no entry (a units-of-production month with no output,
 * or a declining balance that has rounded to nothing). `ScheduleTable` has
 * two states, so a skipped row renders as scheduled and says so in its
 * period label — which is honest, because nothing was posted — rather than
 * being dressed up as posted or hidden.
 */
function monthLabel(row: DepreciationScheduleRowDto): string {
  // `toLocaleDateString` throws RangeError on an invalid Date rather than
  // returning something harmless, so an absent or malformed period end
  // would take the whole screen down instead of showing one blank label.
  const end = new Date(row.periodEnd);
  const base = Number.isNaN(end.getTime())
    ? `Period ${row.periodNumber}`
    : end.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  return row.status === 'SKIPPED' ? `${base} — nothing to post` : base;
}

export function AssetDepreciationPage() {
  const { id } = useParams<{ id: string }>();
  const { isAccounting } = useMode();
  const notify = useNotify();
  const asset = useAsset(id);
  const { data, isLoading, isError, error } = useDepreciationSchedule(id);
  const postOne = usePostDepreciationPeriod(id ?? '');
  const postDue = usePostDueDepreciation();
  const [reviseOpen, setReviseOpen] = useState(false);

  // Every read below goes through these two, not through `data?.x.y`. An
  // optional chain guards only the object it is attached to: `data?.asset`
  // is safe, `data?.asset.assetClass` is NOT — it throws the moment a
  // response arrives without an `asset` key, which is precisely what the
  // Simple-mode vocabulary guard renders every screen against.
  const subject = data?.asset;
  const schedule = data?.schedule ?? [];

  const isIntangible = subject?.assetClass === 'INTANGIBLE';
  const word = isIntangible ? 'Amortization' : 'Depreciation';

  const rows: ScheduleRow[] = useMemo(
    () =>
      schedule.map((row) => ({
        id: row.id,
        periodLabel: monthLabel(row),
        status: row.status === 'POSTED' ? ('posted' as const) : ('scheduled' as const),
        postedLabel: row.postedAt ? new Date(row.postedAt).toLocaleDateString() : undefined,
        values: {
          opening: row.openingBookValue,
          amount: row.depreciationAmount,
          accumulated: row.accumulatedDepreciation,
          closing: row.closingBookValue,
          // A genuine zero is SAID as '0.00' and an inapplicable figure is
          // left absent — `ScheduleTable` renders an absent money value as
          // "not meaningful" (N-07) and would render a bare 0 as a
          // confident zero the backend never computed.
          units: row.unitsThisPeriod ?? undefined,
        },
      })),
    [schedule],
  );

  const columns = useMemo(() => {
    const base = [
      { id: 'opening', label: 'Opening value', type: 'money' as const },
      { id: 'amount', label: word, type: 'money' as const },
      { id: 'accumulated', label: 'Written off to date', type: 'money' as const },
      { id: 'closing', label: 'Closing value', type: 'money' as const },
    ];
    return subject?.depreciationMethod === 'UNITS_OF_PRODUCTION'
      ? [...base, { id: 'units', label: 'Units', type: 'text' as const }]
      : base;
  }, [subject?.depreciationMethod, word]);

  const nextDue = schedule.find(
    (row) => row.status === 'SCHEDULED' && new Date(row.periodEnd) <= new Date(),
  );
  const postedTotal = [...schedule]
    .reverse()
    .find((row) => row.status === 'POSTED')?.accumulatedDepreciation;

  // Blocked on ONE WORD, not on the concept — the same reason
  // `mode/navigation.ts` gives for /prepaid, /deferred-revenue and /loans.
  // `ScheduleTable` hard-codes "Posted" and "Scheduled", and "Posting" is a
  // Tier 1 term (Document 8 §13.3). The distinction those two words carry
  // is the single most important thing on this page — a founder who reads
  // next March's depreciation as already recorded closes the month on the
  // wrong number — so it cannot simply be dropped, and paraphrasing it
  // here would put a second vocabulary next to the component's own. This
  // page becomes a Simple-mode screen the moment those two status words are
  // mode-aware, with no other change.
  if (!isAccounting) {
    return (
      <AccountingOnlyPanel what="It shows a month-by-month plan for how an item loses its value, and each row has to say whether it has actually been recorded yet or is still only planned — which this version can only say in bookkeeping words." />
    );
  }

  return (
    <div className="space-y-6 p-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to={id ? `/assets/${id}` : '/assets'}>
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to the asset
        </Link>
      </Button>

      <QueryBoundary isLoading={isLoading} isError={isError} error={error}>
        {data && subject && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold text-foreground">
                  {word} — {subject.name}
                </h1>
                {data.term && (
                  <p className="mt-1 text-sm text-muted-foreground">{data.term.explanation}</p>
                )}
              </div>
              {!subject.disposalJournalEntryId && !subject.archivedAt && (
                <div className="flex items-center gap-2">
                  <Button variant="outline" onClick={() => setReviseOpen(true)}>
                    Change the terms
                  </Button>
                  {nextDue && (
                    <Button
                      onClick={() =>
                        postOne.mutate(nextDue.id, {
                          onSuccess: (result) => {
                            notify.notifySuccess(
                              result.posted ? `${word} recorded` : 'Already recorded',
                              result.posted
                                ? `${monthLabel(nextDue)}: ${formatMoney(nextDue.depreciationAmount)}`
                                : 'This month had already been recorded — nothing was recorded twice.',
                            );
                          },
                        })
                      }
                      disabled={postOne.isPending}
                    >
                      {postOne.isPending ? 'Recording…' : `Record ${monthLabel(nextDue)}`}
                    </Button>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <StatCard label="Cost" value={formatMoney(subject.cost)} />
              <StatCard label="Worth at the end" value={formatMoney(subject.salvageValue)} />
              <StatCard label="Written off so far" value={formatMoney(postedTotal ?? '0.00')} />
              <StatCard
                label="Over"
                value={`${data.term?.months ?? subject.usefulLifeMonths} months`}
              />
            </div>

            {subject.depreciationMethod === 'NONE' ? (
              <Alert>
                <AlertTitle>This asset does not lose value</AlertTitle>
                <AlertDescription>
                  Nothing is scheduled and nothing will ever be recorded against it. Change the
                  terms above if that is not right — land does not depreciate, but almost everything
                  else does.
                </AlertDescription>
              </Alert>
            ) : (
              <ScheduleTable
                caption={`${word} on ${subject.name} (${subject.assetNumber}).`}
                summary={
                  subject.depreciationMethod === 'DOUBLE_DECLINING'
                    ? 'Double declining: more in the early months, less later. The final month is adjusted so the closing value lands exactly on what you expect it to be worth at the end.'
                    : undefined
                }
                periodLabel="Month"
                columns={columns}
                rows={rows}
                loading={isLoading}
              />
            )}

            {postOne.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't record this month</AlertTitle>
                <AlertDescription>
                  {postOne.error instanceof ApiError
                    ? postOne.error.message
                    : 'Something went wrong.'}
                </AlertDescription>
              </Alert>
            )}
            {postDue.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't record the outstanding months</AlertTitle>
                <AlertDescription>
                  {postDue.error instanceof ApiError
                    ? postDue.error.message
                    : 'Something went wrong.'}
                </AlertDescription>
              </Alert>
            )}
          </div>
        )}
      </QueryBoundary>

      {asset.data && (
        <ReviseDepreciationDialog
          asset={asset.data}
          open={reviseOpen}
          onOpenChange={setReviseOpen}
        />
      )}
    </div>
  );
}

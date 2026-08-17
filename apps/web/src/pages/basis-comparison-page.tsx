import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import type { BasisComparisonDto } from '@nfos/shared';
import { useBasisComparison } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import {
  StatementFooter,
  StatementModeBridge,
  StatementNote,
  StatementPageHeader,
} from '@/components/statements';
import { APP_PERIOD_LABELS, periodRange, type AppPeriod } from '@/mode';
import { formatMoney } from '@/lib/format-money.js';
import { firstOfCurrentMonthIso, todayIso } from '@/lib/current-month.js';

/**
 * FR-156 — the same period counted both ways, side by side.
 *
 * ── This is the screen that teaches, and the shape follows from that ────
 *
 * The PRD calls it "the screen that teaches the concept". Two columns and a
 * difference would not: a founder can already get that by opening the Income
 * Statement twice. What teaches is the fourth column — the SENTENCE saying
 * what each gap IS — and the reconciliation underneath, which takes the one
 * number people care about (the difference in profit) and shows it is made
 * of five ordinary, nameable things.
 *
 * So the page is deliberately not a report layout. It is four rows a person
 * reads downward, each moving for a different reason, ending at profit; then
 * the arithmetic that explains the last row.
 *
 * ── A6: nothing here is computed ───────────────────────────────────────
 *
 * Every figure, every difference and every explanation arrives from the
 * server. This file does not subtract one column from another anywhere —
 * not once — and that is not fastidiousness: a browser that computed the
 * difference could disagree with the reconciliation beside it, and the whole
 * point of the screen is that those two agree.
 *
 * ── Why it does NOT hide in Accounting mode ────────────────────────────
 *
 * Every label and every sentence on this page is written for someone who
 * does not know the words. "Cash basis" appears nowhere; "when the money
 * moved" does. A founder who has never heard of accrual accounting is
 * exactly the reader FR-156 is for, and putting the explanation behind a
 * mode switch would hide it from them.
 */

const COLUMN_HEADINGS = {
  accrual: 'Counting when the work was done',
  cash: 'Counting when the money moved',
} as const;

function ComparisonSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading the comparison">
      <Skeleton className="h-6 w-72" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

export function BasisComparisonPage() {
  return (
    <StatementModeBridge>
      <BasisComparisonScreen />
    </StatementModeBridge>
  );
}

function BasisComparisonScreen() {
  const [startDate, setStartDate] = useState(firstOfCurrentMonthIso());
  const [endDate, setEndDate] = useState(todayIso());

  const { data, isLoading, isError, error } = useBasisComparison({ startDate, endDate });

  function applyPreset(preset: AppPeriod) {
    const range = periodRange(preset, new Date());
    if (!range.from) return;
    setStartDate(range.from);
    setEndDate(range.to);
  }

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/reports">
            <ArrowLeft className="h-4 w-4" />
            Back to reports
          </Link>
        </Button>
        <Button variant="outline" size="sm" onClick={() => window.print()}>
          <Printer className="h-4 w-4" />
          Print
        </Button>
      </div>

      <div className="flex flex-wrap gap-2 print:hidden">
        {(Object.keys(APP_PERIOD_LABELS) as AppPeriod[]).map((preset) => (
          <Button key={preset} variant="outline" size="sm" onClick={() => applyPreset(preset)}>
            {APP_PERIOD_LABELS[preset]}
          </Button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 print:hidden">
        <div className="space-y-1.5">
          <Label htmlFor="basis-comparison-start">From</Label>
          <Input
            id="basis-comparison-start"
            type="date"
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="basis-comparison-end">To</Label>
          <Input
            id="basis-comparison-end"
            type="date"
            value={endDate}
            onChange={(event) => setEndDate(event.target.value)}
          />
        </div>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<ComparisonSkeleton />}
      >
        {data ? <ComparisonBody report={data} /> : null}
      </QueryBoundary>
    </div>
  );
}

function ComparisonBody({ report }: { report: BasisComparisonDto }) {
  return (
    <div className="space-y-6">
      <StatementPageHeader header={report.header} title="Two ways of counting the same period" />

      <p className="max-w-3xl text-sm text-muted-foreground">
        The same months, the same records, counted two ways. One counts income and costs when the
        work happened. The other counts them when the money actually moved. Neither is wrong — they
        answer different questions, and the gap between them is usually the most useful number on
        this page.
      </p>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <caption className="sr-only">
            Income, costs and profit for the period, counted when the work was done and counted when
            the money moved, with the difference and what causes it
          </caption>
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="py-2 text-left font-medium text-muted-foreground">
                <span className="sr-only">What is being counted</span>
              </th>
              <th scope="col" className="py-2 text-right font-medium text-muted-foreground">
                {COLUMN_HEADINGS.accrual}
              </th>
              <th scope="col" className="py-2 text-right font-medium text-muted-foreground">
                {COLUMN_HEADINGS.cash}
              </th>
              <th scope="col" className="py-2 text-right font-medium text-muted-foreground">
                Difference
              </th>
            </tr>
          </thead>
          <tbody>
            {report.lines.map((line) => (
              // The explanation shares the row's own `<tr>` group rather
              // than sitting in a separate paragraph below the table,
              // because a reader scanning the difference column has to be
              // able to find the sentence for THAT row without counting.
              <tr key={line.label} className="border-b border-border align-top">
                <th scope="row" className="py-2 pr-4 text-left font-medium text-foreground">
                  {line.label}
                  <span className="mt-1 block max-w-md text-xs font-normal text-muted-foreground">
                    {line.explanation}
                  </span>
                </th>
                <td className="py-2 text-right tabular-nums text-foreground">
                  {formatMoney(line.accrual)}
                </td>
                <td className="py-2 text-right tabular-nums text-foreground">
                  {formatMoney(line.cash)}
                </td>
                <td className="py-2 text-right tabular-nums text-foreground">
                  {formatMoney(line.difference)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/*
        The reconciliation. Five named parts that add to the gap in profit —
        and the reason the total is printed at the bottom of the same table
        rather than asserted in prose: a reader can add the column themselves
        and find it agrees, which is a far stronger thing than being told it
        does.
      */}
      <section className="space-y-3" aria-labelledby="basis-reconciliation-heading">
        <h2 id="basis-reconciliation-heading" className="text-lg font-semibold text-foreground">
          Where the difference in profit comes from
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] border-collapse text-sm">
            <caption className="sr-only">
              The named parts of the difference in profit between the two ways of counting
            </caption>
            <tbody>
              {report.reconciliation.map((line) => (
                <tr key={line.label} className="border-b border-border align-top">
                  <th scope="row" className="py-2 pr-4 text-left font-normal text-foreground">
                    {line.label}
                    <span className="mt-1 block max-w-lg text-xs text-muted-foreground">
                      {line.explanation}
                    </span>
                  </th>
                  <td className="py-2 text-right tabular-nums text-foreground">
                    {formatMoney(line.difference)}
                  </td>
                </tr>
              ))}
              <tr className="border-t-2 border-foreground">
                <th scope="row" className="py-2 pr-4 text-left font-semibold text-foreground">
                  Difference in profit
                </th>
                <td className="py-2 text-right font-semibold tabular-nums text-foreground">
                  {formatMoney(report.netIncomeDifference)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <StatementNote title="What this comparison does and does not say">
        {report.notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
      </StatementNote>

      <StatementFooter header={report.header} />
    </div>
  );
}

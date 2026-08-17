import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import type {
  RatioCategoryDto,
  RatioDto,
  RatioInputFigureDto,
  RatioReportDto,
  RatioTrendReportDto,
} from '@nfos/shared';
import { useRatios, useRatioTrend } from '@/query';
import { HowToReadThis } from '@/components/learning/how-to-read-this.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import {
  StatementModeBridge,
  StatementNote,
  formatPeriodShort,
  formatStatementTimestamp,
  presentStatementFigure,
  useStatementMode,
} from '@/components/statements';
import { downloadCsv } from '@/lib/csv-export.js';
import { firstOfCurrentMonthIso, todayIso } from '@/lib/current-month.js';

/**
 * Financial ratios (M17, FR-160…FR-166).
 *
 * ── This screen renders text. It does not compute a ratio ───────────────
 *
 * Every number, every percent sign, every "not meaningful", every reading
 * and every limitation on this page is a string the API produced. There is
 * no division anywhere in this file, and that is the single most important
 * thing about it: a ratio screen is the likeliest place in a product like
 * this one for a `Number(a) / Number(b)` to put the word "Infinity" in
 * front of a founder, and the defence is that the client is never handed
 * two numbers to divide (rule A6).
 *
 * ── The §28 gate ────────────────────────────────────────────────────────
 *
 * A ratio renders as a figure only when `presented` is true, and
 * `presented` is true only when the server has all five parts: the value,
 * the formula, the inputs, the reading and the limitation. When it is
 * false the card shows `unavailable.sentence` where the number would have
 * been — it says why instead. That decision is not re-made here; a second
 * gate that could disagree with the first is worse than one gate.
 *
 * ── C-01: nothing on this page is coloured by its value ─────────────────
 *
 * No ratio is green, red, up-arrowed or badged. The same current ratio is
 * comfortable in one trade and alarming in another, and a colour would
 * decide that for a reader who knows their trade far better than this
 * product does. The only visual weight is size.
 */

const CATEGORY_TITLES: Record<RatioCategoryDto, { simple: string; accounting: string }> = {
  LIQUIDITY: { simple: 'Can you pay what is due soon?', accounting: 'Liquidity' },
  PROFITABILITY: { simple: 'How much profit, for the size of you?', accounting: 'Profitability' },
  LEVERAGE: { simple: 'How much is funded by borrowing?', accounting: 'Financial leverage' },
  ACTIVITY: { simple: 'How fast do things move?', accounting: 'Asset turnover' },
};

const CATEGORY_ORDER: RatioCategoryDto[] = ['LIQUIDITY', 'PROFITABILITY', 'LEVERAGE', 'ACTIVITY'];

export function RatiosPage() {
  return (
    <StatementModeBridge>
      <RatiosScreen />
    </StatementModeBridge>
  );
}

function RatiosSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-label="Loading ratios">
      <Skeleton className="h-6 w-64" />
      <Skeleton className="h-[32rem] w-full" />
    </div>
  );
}

function RatiosScreen() {
  const [startDate, setStartDate] = useState(firstOfCurrentMonthIso());
  const [endDate, setEndDate] = useState(todayIso());
  const [showTrend, setShowTrend] = useState(false);

  const params = useMemo(() => ({ startDate, endDate }), [startDate, endDate]);
  const { data, isLoading, isError, error } = useRatios(params);
  // FR-163. Not fetched until asked for: the trend costs roughly a dozen
  // times what this screen costs, and most visits do not open it.
  const trend = useRatioTrend(params, showTrend);

  return (
    <div className="statement-page space-y-6 p-6 print:p-0">
      <Button asChild variant="ghost" size="sm" className="-ml-2 print:hidden">
        <Link to="/reports">
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to Reports
        </Link>
      </Button>

      <HowToReadThis report="ratios" className="print:hidden" />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 print:hidden">
        <div className="space-y-1.5">
          <Label htmlFor="ratios-start">From</Label>
          <Input
            id="ratios-start"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ratios-end">To</Label>
          <Input
            id="ratios-end"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </div>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<RatiosSkeleton />}
      >
        {data ? (
          <RatiosBody
            report={data}
            trend={trend.data}
            trendLoading={showTrend && trend.isLoading}
            showTrend={showTrend}
            onToggleTrend={() => setShowTrend((previous) => !previous)}
          />
        ) : null}
      </QueryBoundary>
    </div>
  );
}

function RatiosBody({
  report,
  trend,
  trendLoading,
  showTrend,
  onToggleTrend,
}: {
  report: RatioReportDto;
  trend: RatioTrendReportDto | undefined;
  trendLoading: boolean;
  showTrend: boolean;
  onToggleTrend: () => void;
}) {
  const { mode } = useStatementMode();
  const periodLabel = formatPeriodShort(report.periodStart, report.periodEnd);

  /** RS-04. Every cell below is a string the server already produced —
   * nothing is recomputed for the file, so the file and the screen cannot
   * disagree. The unavailable ratios export their REASON in the value
   * column rather than an empty cell, for the same reason the screen does. */
  function handleExport() {
    const rows = report.ratios.map((ratio) => [
      mode === 'SIMPLE' ? ratio.plainName : ratio.name,
      ratio.display ?? ratio.unavailable?.label ?? '',
      ratio.formula,
      ratio.inputs
        .map((input) => `${input.label}: ${presentStatementFigure(input.display)}`)
        .join(' · '),
      ratio.reading ?? ratio.unavailable?.sentence ?? '',
      ratio.limitation,
    ]);
    downloadCsv(
      `ratios-${report.periodStart.slice(0, 10)}-to-${report.periodEnd.slice(0, 10)}.csv`,
      [
        'Ratio',
        'Value',
        'How it is worked out',
        'Figures used',
        'What it says',
        'What it does not say',
      ],
      rows,
    );
  }

  return (
    <div className="statement-surface max-w-[1180px] space-y-8 rounded-lg border border-border bg-card p-4 sm:p-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">
              {mode === 'SIMPLE' ? 'How the business is doing' : 'Financial Ratios'}
            </h1>
            <p className="text-sm text-muted-foreground">{periodLabel}</p>
          </div>
          <div className="flex gap-2 print:hidden">
            <Button variant="outline" size="sm" onClick={handleExport}>
              <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Export CSV
            </Button>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Print
            </Button>
          </div>
        </div>
        <p className="max-w-3xl text-sm text-muted-foreground">{report.basisNote}</p>
      </header>

      <div className="print:hidden">
        <Button variant="outline" size="sm" onClick={onToggleTrend} aria-pressed={showTrend}>
          {showTrend ? 'Hide the last twelve periods' : 'Show the last twelve periods'}
        </Button>
      </div>

      {CATEGORY_ORDER.map((category) => {
        const ratios = report.ratios.filter((ratio) => ratio.category === category);
        if (ratios.length === 0) return null;
        const title = CATEGORY_TITLES[category];
        return (
          <section key={category} className="space-y-4" aria-labelledby={`ratio-group-${category}`}>
            <h2
              id={`ratio-group-${category}`}
              className="text-base font-semibold tracking-tight text-foreground"
            >
              {mode === 'SIMPLE' ? title.simple : title.accounting}
            </h2>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {ratios.map((ratio) => (
                <RatioCard
                  key={ratio.key}
                  ratio={ratio}
                  report={report}
                  trend={trend}
                  trendLoading={trendLoading}
                />
              ))}
            </div>
          </section>
        );
      })}

      <LeverageTradeOffPanel leverage={report.leverage} />

      <StatementNote title="Before you act on any of these">
        {report.notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
      </StatementNote>

      <footer className="border-t border-border pt-3 text-xs text-muted-foreground">
        Worked out {formatStatementTimestamp(report.generatedAt)}.
      </footer>
    </div>
  );
}

/**
 * One ratio, with all five of §28's parts or none of them.
 *
 * The unavailable branch is not a smaller version of the available one: it
 * still carries the formula, the figures that were available and the
 * limitation, because a reader who cannot get a number is exactly the
 * reader who needs to see what was being attempted and with what.
 */
function RatioCard({
  ratio,
  report,
  trend,
  trendLoading,
}: {
  ratio: RatioDto;
  report: RatioReportDto;
  trend: RatioTrendReportDto | undefined;
  trendLoading: boolean;
}) {
  const { mode } = useStatementMode();
  const title = mode === 'SIMPLE' ? ratio.plainName : ratio.name;

  return (
    <article className="space-y-3 rounded-lg border border-border p-4">
      <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>

      {/* The figure, or the reason there is none. Never coloured by its
          value (C-01) — the only difference between the two states is that
          an unavailable ratio reads as words rather than digits. */}
      {ratio.presented && ratio.display !== null ? (
        <p className="text-3xl font-semibold tabular-nums tracking-tight">{ratio.display}</p>
      ) : (
        <p
          className="text-xl font-semibold tracking-tight"
          data-testid={`unavailable-${ratio.key}`}
        >
          {ratio.unavailable?.label}
        </p>
      )}

      {ratio.presented && ratio.reading !== null ? (
        <p className="text-sm text-foreground">{ratio.reading}</p>
      ) : (
        <p className="text-sm text-foreground">{ratio.unavailable?.sentence}</p>
      )}

      <dl className="space-y-1 text-sm">
        <div>
          <dt className="text-xs uppercase tracking-wide text-muted-foreground">
            How it is worked out
          </dt>
          <dd className="text-foreground">{ratio.formula}</dd>
        </div>
      </dl>

      <ul className="space-y-1.5 text-sm">
        {ratio.inputs.map((input) => (
          <RatioInputRow key={input.label} input={input} report={report} />
        ))}
      </ul>

      <p className="text-sm text-muted-foreground">
        <span className="font-medium text-foreground">What it does not tell you: </span>
        {ratio.limitation}
      </p>

      {trend || trendLoading ? (
        <RatioTrend ratio={ratio} trend={trend} loading={trendLoading} />
      ) : null}
    </article>
  );
}

/**
 * FR-161 — the input figures, each linking to the statement line it is.
 *
 * The URL is composed here rather than shipped from the API because a route
 * path is this app's own business, not an accounting fact. The DATE in it
 * is the server's: `moment` says which of the report's three moments the
 * figure was read at, so the reader lands on the same day the ratio used.
 */
function RatioInputRow({ input, report }: { input: RatioInputFigureDto; report: RatioReportDto }) {
  const href = drillTo(input.source, input.moment, report);

  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-border/60 pb-1 last:border-0">
      <span className="text-muted-foreground">
        {href ? (
          <Link to={href} className="underline underline-offset-4">
            {input.label}
          </Link>
        ) : (
          input.label
        )}
      </span>
      <span className="tabular-nums text-foreground">{presentStatementFigure(input.display)}</span>

      {/* FR-165 — an averaged input always shows the two endpoints it
          averaged, so the reader never has to take the average on trust. */}
      {input.endpoints ? (
        <ul className="w-full space-y-0.5 pl-4 text-xs text-muted-foreground">
          <li className="flex justify-between gap-3">
            <EndpointLabel
              label={input.endpoints.openingLabel}
              href={drillTo(input.source, 'OPENING', report)}
            />
            <span className="tabular-nums">
              {presentStatementFigure(input.endpoints.openingDisplay)}
            </span>
          </li>
          <li className="flex justify-between gap-3">
            <EndpointLabel
              label={input.endpoints.closingLabel}
              href={drillTo(input.source, 'CLOSING', report)}
            />
            <span className="tabular-nums">
              {presentStatementFigure(input.endpoints.closingDisplay)}
            </span>
          </li>
        </ul>
      ) : null}
    </li>
  );
}

function EndpointLabel({ label, href }: { label: string; href: string | null }) {
  if (!href) return <span>{label}</span>;
  return (
    <Link to={href} className="underline underline-offset-4">
      {label}
    </Link>
  );
}

function drillTo(
  source: RatioInputFigureDto['source'],
  moment: RatioInputFigureDto['moment'],
  report: RatioReportDto,
): string | null {
  if (source === 'INCOME_STATEMENT') {
    return `/reports/income-statement?startDate=${report.periodStart.slice(
      0,
      10,
    )}&endDate=${report.periodEnd.slice(0, 10)}`;
  }
  if (source === 'BALANCE_SHEET') {
    if (moment === 'OPENING')
      return `/reports/balance-sheet?asOf=${report.openingAsOf.slice(0, 10)}`;
    if (moment === 'CLOSING') return `/reports/balance-sheet?asOf=${report.asOf.slice(0, 10)}`;
    // An averaged figure sits between two dates and belongs to neither, so
    // it gets no link of its own — its two endpoints below carry them.
    return null;
  }
  // A figure derived from another ratio on this same page. There is nowhere
  // else to send the reader.
  return null;
}

/**
 * FR-163 — twelve periods, drawn as one plain line.
 *
 * Deliberately unadorned: no fill, no gradient, no colour that varies with
 * direction. A line that turns red on a downward slope has decided that
 * downward is bad, which is the judgement C-01 forbids and which is wrong
 * for at least two of the ratios on this page (a falling collection period
 * is good news, a falling current ratio may be too).
 *
 * A period with no value leaves a GAP rather than dropping to zero. Joining
 * across it would draw a line through a number that does not exist.
 */
function RatioTrend({
  ratio,
  trend,
  loading,
}: {
  ratio: RatioDto;
  trend: RatioTrendReportDto | undefined;
  loading: boolean;
}) {
  if (loading) return <Skeleton className="h-12 w-full" />;
  if (!trend) return null;

  const series = trend.points.map((point) => {
    const found = point.values.find((value) => value.key === ratio.key);
    return {
      label: point.label,
      value: found?.value ?? null,
      display: found?.display ?? null,
      unavailableLabel: found?.unavailableLabel ?? null,
    };
  });

  // The one `Number()` on this page, and it produces a PIXEL COORDINATE,
  // never a figure. The value a reader sees is always the server's own
  // `display` string; nothing below is rendered as text. A value that will
  // not parse is treated as absent rather than plotted at zero.
  const numeric = series
    .map((entry) => (entry.value === null ? null : Number(entry.value)))
    .map((value) => (value === null || !Number.isFinite(value) ? null : value));
  const present = numeric.filter((value): value is number => value !== null);

  if (present.length < 2) {
    return (
      <p className="text-xs text-muted-foreground">
        Not enough periods with a figure to draw a trend yet.
      </p>
    );
  }

  const min = Math.min(...present);
  const max = Math.max(...present);
  const span = max - min || 1;
  const width = 240;
  const height = 40;
  const step = numeric.length > 1 ? width / (numeric.length - 1) : width;

  // Each unbroken run of values becomes its own polyline, so a period with
  // no figure leaves a visible gap instead of being bridged.
  const runs: string[] = [];
  let current: string[] = [];
  for (const [index, value] of numeric.entries()) {
    if (value === null) {
      if (current.length > 1) runs.push(current.join(' '));
      current = [];
      continue;
    }
    const x = index * step;
    const y = height - ((value - min) / span) * height;
    current.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  if (current.length > 1) runs.push(current.join(' '));

  const first = series.find((entry) => entry.display !== null);
  const last = [...series].reverse().find((entry) => entry.display !== null);

  return (
    <figure className="space-y-1">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-10 w-full text-muted-foreground"
        role="img"
        aria-label={`${ratio.name} over the last ${series.length} periods`}
        preserveAspectRatio="none"
      >
        {runs.map((points) => (
          <polyline
            key={points}
            points={points}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      <figcaption className="flex justify-between text-xs text-muted-foreground">
        <span>
          {first?.label} {first?.display}
        </span>
        <span>
          {last?.label} {last?.display}
        </span>
      </figcaption>
    </figure>
  );
}

/**
 * FR-166 / AC-175 — both sides, always, in that order and never one alone.
 *
 * The two halves are separate paragraphs from separate fields on the
 * response for a structural reason: "less debt is better" is what this
 * panel becomes if the second paragraph is ever dropped in a layout pass,
 * and a single blob of prose makes that a one-line edit nobody notices.
 */
function LeverageTradeOffPanel({ leverage }: { leverage: RatioReportDto['leverage'] }) {
  return (
    <section
      className="space-y-3 rounded-lg border border-border p-4"
      aria-labelledby="leverage-trade-off"
    >
      <h2 id="leverage-trade-off" className="text-base font-semibold tracking-tight">
        {leverage.heading}
      </h2>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <p className="text-sm text-foreground">{leverage.upside}</p>
        <p className="text-sm text-foreground">{leverage.downside}</p>
      </div>
      {leverage.worked ? <p className="text-sm text-muted-foreground">{leverage.worked}</p> : null}
    </section>
  );
}

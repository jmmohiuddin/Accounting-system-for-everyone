import { CalendarDays, Info, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Badge } from '@/components/ui/badge.js';
import { EmptyNote } from '@/components/ui/empty-note.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import {
  formatPeriodShort,
  formatStatementDate,
  formatStatementDateLong,
  formatStatementTimestamp,
} from '@/components/statements/statement-format.js';
import { CURRENCY_SYMBOL, formatMoney, formatMoneyPlain } from '@/lib/format-money.js';
import { useTerm } from '@/mode';
import { usePaymentCalendar } from '@/query/hooks/use-payment-calendar.js';
import type {
  CalendarWeekDto,
  MoneyInEntryDto,
  MoneyOutEntryDto,
  PaymentCalendarDto,
} from '@/api/endpoints/payment-calendar.js';

/**
 * The payment calendar — FR-86. "What you owe and when, set against the
 * money you will have."
 *
 * ── This page adds up nothing (A6) ─────────────────────────────────────
 *
 * Not one figure below is derived here. The weekly totals, both running
 * balances, the split between what is agreed and what is guessed, and the
 * shortfall verdict all arrive computed, and this file's entire job is
 * typography and layout. That matters more here than on most screens: the
 * rows are right in front of the component and the arithmetic looks
 * trivial, which is exactly how two screens end up disagreeing about when
 * a business runs out of money.
 *
 * The one thing this page decides is which of two server-computed figures
 * to lead with, and it leads with the pessimistic one everywhere.
 *
 * ── A fact and a projection never share a cell ─────────────────────────
 *
 * The API returns them as separate fields and the screen keeps them
 * separate: "Money you have right now" holds only balances, "coming in" is
 * labelled expected on every row, and each week carries two running
 * balances in two columns rather than one column with a footnote. A reader
 * who glances at a single number is glancing at the honest one.
 *
 * ── C-01: no figure is coloured by its sign ────────────────────────────
 *
 * A running balance that has gone below zero renders in the same ink as
 * every other figure, with the parentheses convention (N-03) carrying the
 * meaning. What DOES change is the row: it gets a "Short" chip and the
 * week is announced in a panel above the table. Urgency is signalled by
 * saying so, never by making an amount red for being large.
 *
 * ── Dates ──────────────────────────────────────────────────────────────
 *
 * Every date on this page goes through `statement-format.ts`, which is
 * pinned to UTC. A payment due on the 1st that renders as the 31st on a
 * host west of Greenwich is not a cosmetic bug on a calendar; it is the
 * calendar being wrong about the only thing it is for.
 */

function CalendarSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Working out what you owe">
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-48 w-full" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}

/** Says out loud how sure a row is. `RECORDED` deliberately gets no chip:
 * a badge on every single row is a badge nobody reads, and the thing worth
 * flagging is the estimate, not the agreement. */
function BasisChip({ basis }: { basis: 'RECORDED' | 'EXPECTED' }) {
  if (basis === 'RECORDED') return null;
  return (
    <Badge variant="outline" className="ml-2 align-middle">
      Estimate
    </Badge>
  );
}

function OverdueChip({ overdue }: { overdue: boolean }) {
  if (!overdue) return null;
  return (
    <Badge variant="warning" className="ml-2 align-middle">
      Late
    </Badge>
  );
}

function MoneyYouHaveNow({ calendar }: { calendar: PaymentCalendarDto }) {
  return (
    // A-06: a `<section>` with no accessible name is not a landmark at all —
    // it is a `<div>` that reads as one in the source. Naming it by its own
    // heading is what lets a screen-reader user jump to "the money I have"
    // rather than to "region".
    <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="money-now">
      <h2 id="money-now" className="text-sm font-semibold text-foreground">
        <Wallet className="mr-1.5 inline h-4 w-4 align-[-2px]" aria-hidden="true" />
        Money you have right now
      </h2>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
        {formatMoney(calendar.moneyYouHaveNow.total)}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        This is money that is actually in your money locations today. Nothing anybody has promised
        you is in this figure.
      </p>
      <ul className="mt-3 space-y-1 text-sm">
        {calendar.moneyYouHaveNow.locations.map((location) => (
          <li key={location.id} className="flex justify-between gap-4">
            <span className="text-muted-foreground">{location.name}</span>
            <span className="tabular-nums text-foreground">{formatMoney(location.balance)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The warning, and the reason it is a panel rather than a red cell.
 *
 * A founder scanning a table can miss a bracketed figure in the fourth
 * column. They cannot miss a sentence at the top that names the week. The
 * "if everyone pays" line is included and is written so it cannot be read
 * as reassurance — it is a condition, not a forecast.
 */
function ShortfallPanel({ calendar }: { calendar: PaymentCalendarDto }) {
  const { shortfall } = calendar;
  if (!shortfall) return null;

  return (
    <Alert variant="destructive">
      <AlertTitle>
        You run out of money in the week of {formatStatementDateLong(shortfall.weekStartDate)}
      </AlertTitle>
      <AlertDescription>
        <p>
          Counting only the money you have now, you are {formatMoney(shortfall.shortBy)} short by
          the end of that week.
        </p>
        <p className="mt-2">
          {shortfall.coveredIfEveryonePays
            ? 'The gap closes only if everyone who owes you pays on the day you asked for. If any of them is late, it does not.'
            : 'Even if everyone who owes you pays on the day you asked for, the gap does not close.'}
        </p>
      </AlertDescription>
    </Alert>
  );
}

function WeeksTable({ calendar }: { calendar: PaymentCalendarDto }) {
  const isShortWeek = (week: CalendarWeekDto) =>
    calendar.shortfall !== null && week.startDate === calendar.shortfall.weekStartDate;

  return (
    <Table
      caption="Week by week: what leaves, what you are hoping for, and what is left."
      summary="One row per week. The last two columns are the same running figure worked out two ways — the first counts only money you already have, the second also counts money people have promised you."
      frozenFirstColumn
    >
      <TableHeader>
        <TableRow>
          <TableHead>Week</TableHead>
          <TableHead numeric>Going out ({CURRENCY_SYMBOL})</TableHead>
          <TableHead numeric>Coming in, if paid on time ({CURRENCY_SYMBOL})</TableHead>
          <TableHead numeric>Left if nobody pays you ({CURRENCY_SYMBOL})</TableHead>
          <TableHead numeric>Left if everyone pays on time ({CURRENCY_SYMBOL})</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {calendar.weeks.map((week) => (
          <TableRow key={week.startDate}>
            <TableCell>
              {formatPeriodShort(week.startDate, week.endDate)}
              {isShortWeek(week) && (
                <Badge variant="destructive" className="ml-2 align-middle">
                  Short
                </Badge>
              )}
            </TableCell>
            <TableCell numeric>{formatMoneyPlain(week.goingOut)}</TableCell>
            <TableCell numeric>{formatMoneyPlain(week.comingInExpected)}</TableCell>
            {/* C-01: no colour by sign. The brackets say it is below zero
                and the chip on the row says what that means. */}
            <TableCell numeric>{formatMoneyPlain(week.moneyLeftIfNobodyPaysYou)}</TableCell>
            <TableCell numeric className="text-muted-foreground">
              {formatMoneyPlain(week.moneyLeftIfEveryonePays)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function MoneyOutRow({ entry }: { entry: MoneyOutEntryDto }) {
  return (
    <li className="rounded-lg border border-border bg-card p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">
          <Link to={entry.href} className="hover:underline">
            {entry.name}
          </Link>
          <OverdueChip overdue={entry.overdue} />
          <BasisChip basis={entry.basis} />
        </h3>
        <span className="tabular-nums text-sm font-semibold text-foreground">
          {formatMoney(entry.amount)}
        </span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {formatStatementDate(entry.dueDate)} — {entry.detail}
      </p>
    </li>
  );
}

function MoneyInRow({ entry }: { entry: MoneyInEntryDto }) {
  return (
    <li className="rounded-lg border border-dashed border-border bg-card p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">
          <Link to={entry.href} className="hover:underline">
            {entry.name}
          </Link>
          <OverdueChip overdue={entry.overdue} />
        </h3>
        <span className="tabular-nums text-sm font-semibold text-foreground">
          {formatMoney(entry.amount)}
        </span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {formatStatementDate(entry.dueDate)} — {entry.detail}
      </p>
    </li>
  );
}

export function PaymentCalendarPage() {
  const { mode } = useTerm();
  const { data, isLoading, isError, error } = usePaymentCalendar();

  const title = mode === 'SIMPLE' ? 'What you owe and when' : 'Payment calendar';

  return (
    <div className="mx-auto max-w-[1180px] space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-foreground">
          <CalendarDays className="mr-2 inline h-6 w-6 align-[-4px]" aria-hidden="true" />
          {title}
        </h1>
        <p className="text-sm text-muted-foreground">
          Everything you have to pay in the next three months, set against the money you have and
          the money you are owed.
        </p>
        {data && (
          <p className="text-sm text-muted-foreground">
            {formatStatementDateLong(data.from)} to {formatStatementDateLong(data.to)}
          </p>
        )}
      </header>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<CalendarSkeleton />}
      >
        {data && (
          <div className="space-y-6">
            <ShortfallPanel calendar={data} />

            <div className="grid gap-4 md:grid-cols-2">
              <MoneyYouHaveNow calendar={data} />

              <section
                className="rounded-lg border border-border bg-card p-4"
                aria-labelledby="money-out-total"
              >
                <h2 id="money-out-total" className="text-sm font-semibold text-foreground">
                  Money going out in this period
                </h2>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
                  {formatMoney(data.totalGoingOut)}
                </p>
                <dl className="mt-3 space-y-1 text-sm">
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Agreed amounts and dates</dt>
                    <dd className="tabular-nums text-foreground">
                      {formatMoney(data.totalGoingOutRecorded)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Worked out by this app</dt>
                    <dd className="tabular-nums text-foreground">
                      {formatMoney(data.totalGoingOutExpected)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">Of that, already late</dt>
                    <dd className="tabular-nums text-foreground">
                      {formatMoney(data.totalAlreadyOverdue)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">
                      Owed to you, if it is all paid on time
                    </dt>
                    <dd className="tabular-nums text-foreground">
                      {formatMoney(data.totalComingInExpected)}
                    </dd>
                  </div>
                </dl>
              </section>
            </div>

            <section className="space-y-3" aria-labelledby="week-by-week">
              <h2 id="week-by-week" className="text-lg font-semibold text-foreground">
                Week by week
              </h2>
              <WeeksTable calendar={data} />
            </section>

            <div className="grid gap-6 lg:grid-cols-2">
              <section className="space-y-3" aria-labelledby="what-to-pay">
                <h2 id="what-to-pay" className="text-lg font-semibold text-foreground">
                  What you have to pay
                </h2>
                {data.moneyOut.length === 0 ? (
                  <EmptyNote
                    icon={CalendarDays}
                    title="You have nothing to pay in this period"
                    description="Bills, renewals and loan repayments will appear here on the date each one falls due."
                  />
                ) : (
                  <ul className="space-y-2">
                    {data.moneyOut.map((entry) => (
                      <MoneyOutRow key={entry.id} entry={entry} />
                    ))}
                  </ul>
                )}
              </section>

              <section className="space-y-3" aria-labelledby="hoping-to-be-paid">
                <h2 id="hoping-to-be-paid" className="text-lg font-semibold text-foreground">
                  What you are hoping to be paid
                </h2>
                <p className="text-sm text-muted-foreground">
                  Every amount here is an estimate. It is money you have asked for, not money you
                  have.
                </p>
                {data.moneyIn.length === 0 ? (
                  <EmptyNote
                    icon={Wallet}
                    title="Nobody owes you anything in this period"
                    description="An invoice you have sent and not been paid for will appear here on the day you asked to be paid."
                  />
                ) : (
                  <ul className="space-y-2">
                    {data.moneyIn.map((entry) => (
                      <MoneyInRow key={entry.id} entry={entry} />
                    ))}
                  </ul>
                )}
              </section>
            </div>

            {/* Rendered on every result, including an empty one — an empty
                calendar looks like a clean bill of health, and that is
                exactly when the sentence about what it cannot see matters
                most. */}
            <section
              className="rounded-lg border border-border bg-muted/40 p-4"
              aria-labelledby="limits"
            >
              <h2 id="limits" className="text-sm font-semibold text-foreground">
                <Info className="mr-1.5 inline h-4 w-4 align-[-2px]" aria-hidden="true" />
                What this cannot tell you
              </h2>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
                {data.limitations.map((limitation) => (
                  <li key={limitation}>{limitation}</li>
                ))}
              </ul>
            </section>

            <footer className="text-xs text-muted-foreground">
              Worked out {formatStatementTimestamp(data.generatedAt)}.
            </footer>
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}

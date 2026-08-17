import { useId, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiError } from '@/api';
import type {
  CloseChecklistItemDto,
  CloseVerificationResultDto,
  FiscalPeriodDto,
  FiscalPeriodType,
} from '@/api/endpoints/close.js';
import { verificationFromError } from '@/api/endpoints/close.js';
import { useMode } from '@/mode';
import {
  useCloseChecklist,
  useCloseRuns,
  useCompleteChecklistItem,
  useCurrentFiscalPeriod,
  useFiscalPeriods,
  useLockPeriod,
  useOpenFiscalYear,
  usePostClosingEntries,
  useReopenPeriod,
  useRollForwardYearEnd,
  useSkipChecklistItem,
  useStartClose,
} from '@/query/hooks/use-close.js';
import { cn } from '@/lib/utils.js';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Checklist, type ChecklistStep } from '@/components/ui/checklist.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Select } from '@/components/ui/select.js';
import { Textarea } from '@/components/ui/textarea.js';
import { formatDayLong, formatDayRange, toDateOnly } from '@/lib/format-period.js';
import { formatMoney } from '@/lib/format-money.js';
import { AccountingOnlyPanel, AdjustmentProposalList } from './adjustments-page.js';

/**
 * Period Close — PRD screen 55, FR-140 to FR-147.
 *
 * The close engine (907 lines, eight endpoints, two test suites) had no
 * user interface at all. This is it.
 *
 * ── FR-140: the checklist, in dependency order, with named blockers ─────
 *
 * Rendered through the shared `Checklist` primitive, whose `blockedBy` is
 * *type-required* on a blocked step. That typing is the requirement made
 * unbreakable: "Reconcile every money location — Blocked", with nothing
 * beside it, does not compile. The API already computes the blocker text
 * live on every read (a blocker clears through work done on a completely
 * different screen), so this page passes it straight through.
 *
 * ── FR-147: verification is not a claim this page makes ────────────────
 *
 * Post-close verification runs INSIDE the posting transaction. A failure
 * therefore rolls the four closing entries back and comes to the client as
 * an ERROR, never as a 201 carrying `passed: false`. So there are exactly
 * two outcomes on screen and they cannot be confused: a verification panel
 * listing every check that passed, or a destructive alert saying what
 * failed and that nothing was recorded. There is no state in which this
 * page shows a success message alongside a failed check.
 *
 * ── FR-141 lives here too ──────────────────────────────────────────────
 *
 * A close that skips the adjustments due in the period closes the wrong
 * numbers, so the proposal list is rendered inline, for the period being
 * closed. It is the same component the Adjusting Entries screen uses —
 * imported, not re-implemented, so the two screens cannot come to disagree
 * about what a proposal says.
 *
 * ── Why this screen refuses in Simple mode ─────────────────────────────
 *
 * Not a style choice, and not one this page could work around. The step
 * labels and the blocker sentences are generated *by the server*, in
 * accounting vocabulary — "Review the adjusted trial balance", "the trial
 * balance does not balance: debits X against credits Y". Paraphrasing them
 * on the client would either leak the terms anyway or replace an
 * actionable sentence with an invented one, and FR-140's entire value is
 * that the blocker says what to go and fix. §2.1's answer for a surface
 * like this is to hide it rather than paraphrase it; §2.4's is the switch,
 * one click away.
 */

const PERIOD_STATUS_WORD: Record<FiscalPeriodDto['status'], string> = {
  OPEN: 'Open',
  CLOSING: 'Closing',
  CLOSED: 'Closed',
  LOCKED: 'Locked',
};

const PERIOD_STATUS_VARIANT: Record<
  FiscalPeriodDto['status'],
  'default' | 'secondary' | 'success' | 'outline'
> = {
  OPEN: 'outline',
  CLOSING: 'default',
  CLOSED: 'secondary',
  LOCKED: 'success',
};

/** The two steps the engine owns (`ENGINE_OWNED_CHECKLIST_ITEMS`), and the
 * real action each one is. The service refuses to let either be ticked by
 * hand — doing so would let a period be locked with the checklist claiming
 * work the ledger never received — so the button on those rows performs
 * the work rather than recording an opinion about it. */
const ENGINE_ACTION_LABELS: Record<string, string> = {
  POST_CLOSING_ENTRIES: 'Post the closing entries',
  LOCK_PERIOD: 'Lock the period',
};

function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Something went wrong. Nothing was recorded.';
}

/**
 * The wire checklist, in the shape the shared primitive takes.
 *
 * Three decisions worth naming, because the PRD does not settle them:
 *
 * 1. **`SKIPPED` has no state of its own in `Checklist`.** The schema is
 *    explicit that skipped is distinct from complete "so a close that
 *    skipped a step never reads as one that performed it", and the
 *    primitive offers only done/current/upcoming/blocked. Rather than
 *    quietly file a skip under "Done", the word *skipped* is put in the
 *    step's own title AND in the line under it with the reason, so both the
 *    heading and the detail say it. The badge is the only part that reads
 *    "Done", and it is true in the sense that matters here: the step is
 *    settled and is not holding the close up.
 * 2. **The first unsettled step is `current`, the rest `upcoming`.** The
 *    service already blocks everything after the first unsettled step, so
 *    in practice at most one step is `PENDING`; this is defence in depth.
 * 3. **A `BLOCKED` step with no reason.** The service derives the status
 *    FROM the blocker, so this is unreachable — but the wire type permits
 *    `null`, and the primitive's type will not accept a blocked step
 *    without a reason. The fallback says the true thing (we do not know
 *    yet) rather than inventing a plausible blocker.
 */
function toChecklistSteps(
  items: CloseChecklistItemDto[],
  actions: {
    onComplete: (itemKey: string) => void;
    onPostClosingEntries: () => void;
    onLock: () => void;
  },
): ChecklistStep[] {
  const firstUnsettledIndex = items.findIndex(
    (item) => item.status !== 'COMPLETE' && item.status !== 'SKIPPED',
  );

  return items.map((item, index) => {
    const actionLabel = item.userCompletable
      ? 'Mark as reviewed'
      : ENGINE_ACTION_LABELS[item.itemKey];
    const onAction = item.userCompletable
      ? () => actions.onComplete(item.itemKey)
      : item.itemKey === 'POST_CLOSING_ENTRIES'
        ? actions.onPostClosingEntries
        : item.itemKey === 'LOCK_PERIOD'
          ? actions.onLock
          : undefined;

    const base = {
      id: item.itemKey,
      title: item.status === 'SKIPPED' ? `${item.label} — skipped` : item.label,
      ...(actionLabel && onAction ? { actionLabel, onAction } : {}),
    };

    if (item.status === 'COMPLETE' || item.status === 'SKIPPED') {
      return {
        ...base,
        status: 'done' as const,
        completedLabel:
          item.status === 'SKIPPED'
            ? `Skipped. Reason: ${item.skipReason ?? 'none recorded'}`
            : item.completedAt
              ? `Reviewed ${formatDayLong(item.completedAt)}`
              : undefined,
      };
    }

    if (item.status === 'BLOCKED') {
      return {
        ...base,
        status: 'blocked' as const,
        blockedBy:
          item.blockerReason ??
          'This step is not ready yet, and the server did not say why. Reload to check again.',
      };
    }

    return {
      ...base,
      status: index === firstUnsettledIndex ? ('current' as const) : ('upcoming' as const),
    };
  });
}

/**
 * FR-142 / FR-147. Every check, by name, with the word — never a tick on
 * its own (A-03). Announced when it appears (A-07).
 *
 * Rendered for a FAILED verification as well as a passing one, and that is
 * the more important case. Verification is three separate checks
 * (`close.service.ts:730-800`) — every temporary account zero, Income
 * Summary cleared, and ΔRetained Earnings equal to net income less
 * distributions — and they are separate because they fail for different
 * reasons and are fixed in different places. Showing only the flattened
 * message sentence tells a founder *that* something did not add up and
 * never *which*, which is not something they can act on.
 *
 * The heading is `id`-ed off `useId` rather than a constant, because the
 * panel can legitimately appear twice on one screen — a fresh failure
 * above the stored result of the last run.
 */
function VerificationPanel({
  verification,
  heading,
}: {
  verification: CloseVerificationResultDto;
  heading: string;
}) {
  const headingId = `${useId()}-verification-heading`;

  return (
    <section
      aria-labelledby={headingId}
      aria-live="polite"
      className={cn(
        'rounded-lg border p-4',
        verification.passed ? 'border-border' : 'border-destructive',
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={headingId} className="text-sm font-semibold text-foreground">
          {heading}
        </h3>
        <Badge variant={verification.passed ? 'success' : 'destructive'}>
          {verification.passed ? 'Passed' : 'Failed'}
        </Badge>
      </div>

      <table className="mt-3 w-full border-collapse text-sm">
        <caption className="sr-only">
          The figures post-close verification checked, and the outcome of each check
        </caption>
        <tbody>
          {(
            [
              ['Net income', verification.netIncome],
              ['Distributions', verification.distributions],
              ['Change in retained earnings', verification.retainedEarningsChange],
              ['Income Summary balance', verification.incomeSummaryBalance],
            ] as const
          ).map(([label, value]) => (
            <tr key={label} className="border-b border-border">
              <th scope="row" className="py-1.5 text-left font-normal text-muted-foreground">
                {label}
              </th>
              <td className="py-1.5 text-right tabular-nums text-foreground">
                {formatMoney(value)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="mt-3 space-y-2">
        {verification.checks.map((check) => (
          <li key={check.id} className="flex flex-wrap items-start gap-2 text-sm">
            <Badge variant={check.passed ? 'success' : 'destructive'}>
              {check.passed ? 'Passed' : 'Failed'}
            </Badge>
            <span className="min-w-0 flex-1">
              <span className="font-medium text-foreground">{check.name}</span>{' '}
              <span className="text-muted-foreground">{check.message}</span>
            </span>
          </li>
        ))}
      </ul>

      <p className="mt-3 text-xs text-muted-foreground">
        Checked {formatDayLong(verification.checkedAt)}.
      </p>
    </section>
  );
}

/** The mandatory reason on a skip and on a reopen, as a real field with a
 * real error association (A-11, F-04) rather than a `window.prompt`. */
function ReasonField({
  id,
  label,
  hint,
  value,
  onChange,
  invalid,
}: {
  id: string;
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
  invalid: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={`${id}-hint`}
        error={invalid ? 'A reason is required, and it is kept in the audit trail.' : undefined}
      />
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {hint}
      </p>
    </div>
  );
}

/**
 * FR-01 / FR-146 — opening a financial year.
 *
 * This is the screen's most consequential panel and it looks like the least.
 * Until the API grew `POST /close/periods` there was NO WAY to create a
 * fiscal period at all: the only one that existed came from the database
 * seed, and once it ended the business could not keep books. So this has to
 * be reachable BEFORE any period exists, which is why it is rendered outside
 * the workspace and above the period picker rather than inside a close.
 *
 * The year is entered as the calendar year it STARTS in, and the field spells
 * the full range back as you type — "2027" and "2027–28" are the same year to
 * an accountant and different years to anyone reading a form, and the one
 * thing this must not do is quietly open the wrong twelve months.
 */
function OpenFinancialYear({ suggestedYear }: { suggestedYear: number }) {
  const openYear = useOpenFiscalYear();
  const fieldId = useId();
  const [year, setYear] = useState(String(suggestedYear));
  const [periodType, setPeriodType] = useState<FiscalPeriodType>('MONTH');
  const [attempted, setAttempted] = useState(false);

  const parsed = Number(year);
  const valid = /^\d{4}$/.test(year) && parsed >= 2000 && parsed <= 2200;

  return (
    <section
      className="space-y-4 rounded-lg border border-border p-4"
      aria-labelledby={`${fieldId}-heading`}
    >
      <div>
        <h2 id={`${fieldId}-heading`} className="text-sm font-medium text-foreground">
          Open a financial year
        </h2>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          A financial year runs 1 July to 30 June. Opening one creates every period in it at once,
          so there is never a date the books have nowhere to put. Nothing is recorded and no figure
          changes.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-1.5">
          <Label htmlFor={`${fieldId}-year`}>Year</Label>
          {/*
            The validity message is shown only after a submit ATTEMPT, which
            is the same rule `ReasonField` follows below — and here it is
            load-bearing rather than merely consistent. `Input` renders a bare
            `<input>` with no `error` and a wrapped one with it, so flipping
            `error` mid-keystroke remounts the field and drops the focus: the
            founder types "2030" and four characters in, the box is empty.
          */}
          <Input
            id={`${fieldId}-year`}
            inputMode="numeric"
            className="w-32"
            value={year}
            onChange={(event) => setYear(event.target.value)}
            error={
              attempted && !valid
                ? 'Enter the four-digit year the financial year starts in.'
                : undefined
            }
            aria-describedby={`${fieldId}-range`}
          />
          <p id={`${fieldId}-range`} className="text-xs text-muted-foreground">
            {valid ? `1 July ${parsed} to 30 June ${parsed + 1}` : 'The year it starts in.'}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${fieldId}-type`}>Close every</Label>
          <Select
            id={`${fieldId}-type`}
            value={periodType}
            onChange={(event) => setPeriodType(event.target.value as FiscalPeriodType)}
          >
            <option value="MONTH">Month — 12 periods</option>
            <option value="QUARTER">Quarter — 4 periods</option>
            <option value="YEAR">Year — 1 period</option>
          </Select>
        </div>

        <Button
          className="mb-1"
          disabled={openYear.isPending}
          onClick={() => {
            setAttempted(true);
            if (!valid) return;
            // A NUMBER, never the string the field holds — the API schema
            // takes an integer, and a screen that sent "2030" would fail at
            // the last possible moment for no reason the user could see.
            openYear.mutate({ fiscalYear: parsed, periodType });
          }}
        >
          Open this year
        </Button>
      </div>

      <div aria-live="polite">
        {openYear.isSuccess && openYear.data.length > 0 && (
          <p className="text-sm text-foreground">
            Opened {openYear.data.length} period{openYear.data.length === 1 ? '' : 's'}, from{' '}
            {formatDayLong(openYear.data[0]!.periodStart)} to{' '}
            {formatDayLong(openYear.data[openYear.data.length - 1]!.periodEnd)}.
          </p>
        )}
      </div>
      {openYear.isError && (
        <Alert variant="destructive">
          <AlertTitle>That year was not opened</AlertTitle>
          <AlertDescription>{describeError(openYear.error)}</AlertDescription>
        </Alert>
      )}
    </section>
  );
}

/** "2040–41". A financial year is labelled by the calendar year it starts in,
 * and a founder reading "2040" against a period ending in June 2041 has every
 * reason to think it is wrong — so both halves are always shown. Matches the
 * API's own `describeFiscalYear` exactly. */
function describeFinancialYear(fiscalYear: number): string {
  return `${fiscalYear}–${String((fiscalYear + 1) % 100).padStart(2, '0')}`;
}

/**
 * FR-146 — year-end. Shown only on the last period of a financial year.
 *
 * The copy is doing real work here. "Roll retained earnings forward" sounds
 * like an instruction to record something, and a founder who expects an entry
 * and sees none will reasonably think the step failed. So the panel says
 * plainly that nothing is recorded, and then SHOWS why that is right: the
 * closing figure and the opening figure, side by side, as the same number. A
 * figure repeated is more convincing than a sentence explaining it.
 */
function YearEnd({ period }: { period: FiscalPeriodDto }) {
  const yearEnd = useRollForwardYearEnd(period.id);
  const headingId = `${useId()}-year-end`;
  const settled = period.status === 'CLOSED' || period.status === 'LOCKED';

  return (
    <section className="space-y-4" aria-labelledby={headingId}>
      <h2 id={headingId} className="text-lg font-semibold text-foreground">
        Year-end
      </h2>
      <p className="max-w-3xl text-sm text-muted-foreground">
        This is the last period of {describeFinancialYear(period.fiscalYear!)}. Finishing the year
        opens the next one, so the business has somewhere to work from 1 July. Nothing is recorded:
        retained earnings is a permanent balance and already holds this year&apos;s result, so it
        carries over by staying exactly where it is.
      </p>

      {!settled && (
        <p className="text-sm text-muted-foreground">
          Close this period first — the figures carried into the next year are the ones the closing
          entries produce.
        </p>
      )}

      <Button onClick={() => yearEnd.mutate()} disabled={!settled || yearEnd.isPending}>
        Finish the year and open the next one
      </Button>

      <div aria-live="polite">
        {yearEnd.isSuccess && (
          <div className="space-y-3 rounded-lg border border-border p-4">
            <h3 className="text-sm font-semibold text-foreground">
              {yearEnd.data.openedPeriods.length > 0
                ? `${describeFinancialYear(yearEnd.data.nextFiscalYear)} is open — ${yearEnd.data.openedPeriods.length} period${yearEnd.data.openedPeriods.length === 1 ? '' : 's'}`
                : `${describeFinancialYear(yearEnd.data.nextFiscalYear)} was already open`}
            </h3>

            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">
                What the books held at the end of the year and at the start of the next
              </caption>
              <thead>
                <tr className="border-b border-border">
                  <th scope="col" className="py-1.5 text-left font-normal text-muted-foreground">
                    <span className="sr-only">Balance</span>
                  </th>
                  <th scope="col" className="py-1.5 text-right font-normal text-muted-foreground">
                    End of {yearEnd.data.fiscalYear}
                  </th>
                  <th scope="col" className="py-1.5 text-right font-normal text-muted-foreground">
                    Start of {yearEnd.data.nextFiscalYear}
                  </th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    [
                      'Retained earnings',
                      yearEnd.data.carryForward.closingRetainedEarnings,
                      yearEnd.data.carryForward.openingRetainedEarnings,
                    ],
                    [
                      'Total owner equity',
                      yearEnd.data.carryForward.closingEquity,
                      yearEnd.data.carryForward.openingEquity,
                    ],
                  ] as const
                ).map(([label, closing, opening]) => (
                  <tr key={label} className="border-b border-border">
                    <th scope="row" className="py-1.5 text-left font-normal text-muted-foreground">
                      {label}
                    </th>
                    <td className="py-1.5 text-right tabular-nums text-foreground">
                      {formatMoney(closing)}
                    </td>
                    <td className="py-1.5 text-right tabular-nums text-foreground">
                      {formatMoney(opening)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <p className="text-xs text-muted-foreground">
              The two columns match because nothing was recorded —{' '}
              {formatMoney(yearEnd.data.carryForward.closingRetainedEarnings)} was already in
              retained earnings and stayed there.
            </p>
          </div>
        )}
      </div>

      {yearEnd.isError && (
        <Alert variant="destructive">
          <AlertTitle>The year was not finished — nothing was changed</AlertTitle>
          <AlertDescription>{describeError(yearEnd.error)}</AlertDescription>
        </Alert>
      )}
    </section>
  );
}

/** True when this period ends its own financial year — 30 June of the year
 * after the one it is labelled with. Derived from the two fields the API
 * sends rather than from a month name, so a period with no year label (one
 * not created by "open a financial year") correctly gets no year-end panel
 * instead of a broken one. */
function endsItsFinancialYear(period: FiscalPeriodDto): boolean {
  if (period.fiscalYear === null) return false;
  const end = new Date(period.periodEnd);
  if (Number.isNaN(end.getTime())) return false;
  return (
    end.getUTCFullYear() === period.fiscalYear + 1 &&
    end.getUTCMonth() === 5 &&
    end.getUTCDate() === 30
  );
}

function CloseWorkspace({ period }: { period: FiscalPeriodDto }) {
  const checklist = useCloseChecklist(period.id);
  const runs = useCloseRuns(period.id);
  const startClose = useStartClose();
  const complete = useCompleteChecklistItem(period.id);
  const skip = useSkipChecklistItem(period.id);
  const postClosingEntries = usePostClosingEntries(period.id);
  const lock = useLockPeriod(period.id);
  const reopen = useReopenPeriod(period.id);

  const [skipItemKey, setSkipItemKey] = useState('');
  const [skipReason, setSkipReason] = useState('');
  const [skipAttempted, setSkipAttempted] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [reopenAttempted, setReopenAttempted] = useState(false);

  const items = checklist.data ?? [];
  const steps = toChecklistSteps(items, {
    onComplete: (itemKey) => complete.mutate(itemKey),
    onPostClosingEntries: () => postClosingEntries.mutate(),
    onLock: () => lock.mutate(),
  });
  const skippable = items.filter(
    (item) => item.userCompletable && item.status !== 'COMPLETE' && item.status !== 'SKIPPED',
  );

  /**
   * What `lockPeriod` refuses on, listed the same way the service lists it
   * (`close.service.ts:413-424`): every step except LOCK_PERIOD itself that
   * is neither complete nor skipped.
   *
   * The service flattens exactly this into one `ConflictError` sentence
   * joined by semicolons. That sentence is the authority and is shown
   * verbatim — but a wall of semicolons is not a list a person can work
   * through, so the same items are also rendered as one. This is a display
   * list re-read from data already on screen, not a second opinion: both
   * come from the same `getChecklist` call, so they cannot disagree.
   */
  const outstandingForLock = items.filter(
    (item) =>
      item.itemKey !== 'LOCK_PERIOD' && item.status !== 'COMPLETE' && item.status !== 'SKIPPED',
  );

  // FR-147, both times it runs. TR-CLO-01 verification executes inside the
  // posting transaction AND again at the lock, and each failure is a 422
  // carrying the three named checks in the error's `details`. Nothing is
  // committed either time.
  const postFailure = verificationFromError(postClosingEntries.error);
  const lockFailure = verificationFromError(lock.error);

  // A close that has not been started has no checklist to read — the
  // service says so with a 404 rather than an empty list, because "no
  // close yet" and "a close with nothing in it" are different situations.
  const notStarted =
    checklist.isError && checklist.error instanceof ApiError && checklist.error.status === 404;

  if (notStarted) {
    return (
      <div className="space-y-4 rounded-lg border border-dashed border-border p-6">
        <div>
          <h2 className="text-sm font-medium text-foreground">No close has been started yet</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Starting one seeds the checklist for this period and moves it from Open to Closing.
            Nothing is posted and nothing is locked by starting.
          </p>
        </div>
        <Button onClick={() => startClose.mutate(period.id)} disabled={startClose.isPending}>
          Start closing this period
        </Button>
        {startClose.isError && (
          <Alert variant="destructive">
            <AlertTitle>Couldn&apos;t start the close</AlertTitle>
            <AlertDescription>{describeError(startClose.error)}</AlertDescription>
          </Alert>
        )}
      </div>
    );
  }

  const latestRun = runs.data?.[0];
  const storedVerification = latestRun?.verification ?? null;

  return (
    <div className="space-y-8">
      <section className="space-y-4" aria-labelledby="checklist-heading">
        <h2 id="checklist-heading" className="sr-only">
          Close checklist
        </h2>
        <QueryBoundary
          isLoading={checklist.isLoading}
          isError={checklist.isError}
          error={checklist.error}
        >
          <Checklist
            label={`Close checklist for ${formatDayRange(period.periodStart, period.periodEnd)}`}
            title="Steps, in the order they have to happen"
            steps={steps}
            // A locked period's checklist is history. Read-only removes the
            // buttons rather than dimming them (§6.4): there is no action
            // left on a locked period, so a row of greyed controls would
            // only suggest the product is broken.
            readOnly={period.status === 'LOCKED'}
            error={
              complete.isError
                ? describeError(complete.error)
                : skip.isError
                  ? describeError(skip.error)
                  : undefined
            }
          />
        </QueryBoundary>

        {skippable.length > 0 && (
          <details className="rounded-lg border border-border p-4">
            <summary className="cursor-pointer text-sm font-medium text-foreground">
              Skip a step instead
            </summary>
            <div className="mt-4 space-y-4">
              <p className="text-sm text-muted-foreground">
                A skipped step is recorded as skipped, with your reason, and never as done. The two
                steps the engine performs itself cannot be skipped.
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="skip-step">Step</Label>
                <Select
                  id="skip-step"
                  value={skipItemKey}
                  onChange={(event) => setSkipItemKey(event.target.value)}
                >
                  <option value="">Choose a step</option>
                  {skippable.map((item) => (
                    <option key={item.itemKey} value={item.itemKey}>
                      {item.label}
                    </option>
                  ))}
                </Select>
              </div>
              <ReasonField
                id="skip-reason"
                label="Why are you skipping it?"
                hint="The engine refuses a skip without one."
                value={skipReason}
                onChange={setSkipReason}
                invalid={skipAttempted && !skipReason.trim()}
              />
              <Button
                variant="outline"
                onClick={() => {
                  setSkipAttempted(true);
                  if (!skipItemKey || !skipReason.trim()) return;
                  skip.mutate({ itemKey: skipItemKey, reason: skipReason });
                }}
                disabled={skip.isPending}
              >
                Skip this step
              </Button>
            </div>
          </details>
        )}
      </section>

      {/*
        FR-141. Deliberately between the checklist and the closing entries,
        because that is where it belongs in the work: closing a period
        before its adjustments are in closes the wrong numbers.
      */}
      <section className="space-y-4" aria-labelledby="close-proposals-heading">
        <div>
          <h2 id="close-proposals-heading" className="text-lg font-semibold text-foreground">
            Adjustments due in this period
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Each one shows what the engine computed and what would be wrong on this period&apos;s
            statements without it. Accept or reject each before closing — nothing here posts on its
            own.
          </p>
        </div>
        <AdjustmentProposalList
          periodStart={toDateOnly(period.periodStart)}
          periodEnd={toDateOnly(period.periodEnd)}
        />
      </section>

      <section className="space-y-4" aria-labelledby="verification-section-heading">
        <h2 id="verification-section-heading" className="text-lg font-semibold text-foreground">
          Post-close verification
        </h2>

        {/*
          FR-147, and the whole reason this block is shaped this way.
          Verification runs inside the posting transaction, so a failure
          ROLLS THE FOUR ENTRIES BACK and arrives as an error. There is no
          branch here that renders a success state next to a failed check,
          because the API cannot produce one.
        */}
        {postClosingEntries.isError && (
          <>
            <Alert variant="destructive">
              <AlertTitle>The close did not go through — nothing was recorded</AlertTitle>
              <AlertDescription>{describeError(postClosingEntries.error)}</AlertDescription>
            </Alert>
            {postFailure && (
              <VerificationPanel
                verification={postFailure}
                heading="Which of the checks did not pass"
              />
            )}
          </>
        )}

        {lock.isError && (
          <>
            <Alert variant="destructive">
              <AlertTitle>The period was not locked — nothing was changed</AlertTitle>
              <AlertDescription>{describeError(lock.error)}</AlertDescription>
            </Alert>
            {/*
              The lock is re-verified AT the lock rather than trusting the
              earlier run, because adjusting entries can legitimately land
              in between and the lock is the point of no return. So a lock
              can fail for either of two quite different reasons, and the
              user has to be told which: checks that did not add up, or
              steps that are simply not finished.
            */}
            {lockFailure && (
              <VerificationPanel
                verification={lockFailure}
                heading="Which of the checks did not pass"
              />
            )}
            {!lockFailure && outstandingForLock.length > 0 && (
              <div className="rounded-lg border border-destructive p-4">
                <h3 className="text-sm font-semibold text-foreground">Still to do first</h3>
                <ul className="mt-2 space-y-2">
                  {outstandingForLock.map((item) => (
                    <li key={item.itemKey} className="text-sm">
                      <span className="font-medium text-foreground">{item.label}</span>
                      {item.blockerReason && (
                        <span className="block text-xs text-muted-foreground">
                          {item.blockerReason}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        {postClosingEntries.isSuccess && (
          <VerificationPanel
            verification={postClosingEntries.data.verification}
            heading="This close was verified before it was allowed to stand"
          />
        )}
        {!postClosingEntries.isSuccess &&
          !postClosingEntries.isError &&
          !lock.isError &&
          storedVerification && (
            <VerificationPanel
              verification={storedVerification}
              heading="The last close of this period was verified"
            />
          )}
        {!postClosingEntries.isSuccess &&
          !postClosingEntries.isError &&
          !lock.isError &&
          !storedVerification && (
            <p className="text-sm text-muted-foreground">
              Verification runs twice: once as part of posting the closing entries, and again at the
              lock, because entries can land in between and the lock is the point of no return. It
              has to pass both times. Its result appears here once the close runs.
            </p>
          )}
      </section>

      {(period.status === 'CLOSED' || period.status === 'LOCKED') && (
        <section className="space-y-4" aria-labelledby="reopen-heading">
          <h2 id="reopen-heading" className="text-lg font-semibold text-foreground">
            Reopen this period
          </h2>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Reopening reverses the closing entries as one linked set — it never deletes them. The
            reason is required and it is written to the audit trail with your name against it
            (FR-144).
          </p>
          <ReasonField
            id="reopen-reason"
            label="Why are you reopening it?"
            hint="Kept permanently in the audit trail."
            value={reopenReason}
            onChange={setReopenReason}
            invalid={reopenAttempted && !reopenReason.trim()}
          />
          <Button
            variant="outline"
            onClick={() => {
              setReopenAttempted(true);
              if (!reopenReason.trim()) return;
              reopen.mutate(reopenReason);
            }}
            disabled={reopen.isPending}
          >
            Reopen the period
          </Button>
          <div aria-live="polite">
            {reopen.isSuccess && (
              <p className="text-sm text-foreground">
                Reopened. {reopen.data.reversalEntries.length} reversing entries were posted, and
                the period is Open again.
              </p>
            )}
          </div>
          {reopen.isError && (
            <Alert variant="destructive">
              <AlertTitle>The period was not reopened</AlertTitle>
              <AlertDescription>{describeError(reopen.error)}</AlertDescription>
            </Alert>
          )}
        </section>
      )}
    </div>
  );
}

/**
 * The year the "open a financial year" field starts on: the one after the
 * latest year already opened, or the year containing today when nothing has
 * been opened at all.
 *
 * A default, never a decision — the field is editable and the range is spelled
 * out beside it. What this avoids is the common case being a retype: a founder
 * opening next year almost always wants exactly the year after the last one,
 * and a business with no periods at all wants the year it is currently in.
 */
function suggestedFinancialYear(periods: FiscalPeriodDto[] | undefined): number {
  const now = new Date();
  // Same rule as the API's `fiscalYearOf`: July onwards is the year that just
  // started, January to June belongs to the year that started last July.
  const currentYear = now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;

  const opened = (periods ?? [])
    .map((period) => period.fiscalYear)
    .filter((year): year is number => year !== null);

  return opened.length === 0 ? currentYear : Math.max(...opened) + 1;
}

export function PeriodClosePage() {
  const { isAccounting } = useMode();
  const [searchParams, setSearchParams] = useSearchParams();
  const periods = useFiscalPeriods();
  const currentPeriod = useCurrentFiscalPeriod();

  /**
   * Which period the screen opens on, in order of how much it knows about
   * what the user wants:
   *
   * 1. the one in the URL, so a link to a specific close still lands on it;
   * 2. the period containing today, which is the one a founder closing a
   *    month almost always means;
   * 3. the first in the list, which arrives newest-first from the API and
   *    is not re-sorted here.
   */
  const requestedId = searchParams.get('periodId');
  const period =
    periods.data?.find((candidate) => candidate.id === requestedId) ??
    periods.data?.find((candidate) => candidate.id === currentPeriod.data?.id) ??
    periods.data?.[0];

  if (!isAccounting) {
    return (
      <AccountingOnlyPanel what="Closing a period is a sequence of bookkeeping checks, and the checks name themselves in bookkeeping words — there is no plain-language version of them that would still be the same check." />
    );
  }

  return (
    <div className="space-y-8 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Period Close</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          The steps that have to happen before a period can be closed, in the order they depend on
          each other. A step that cannot go yet says what it is waiting on.
        </p>
      </div>

      <QueryBoundary isLoading={periods.isLoading} isError={periods.isError} error={periods.error}>
        {/*
          Rendered whether or not any period exists, and BEFORE the picker.
          With no periods there is nothing else on this screen to do; with
          periods there is still a next year to open — a business that reaches
          1 July with no period covering it can record nothing at all, and the
          only place in the product that fixes that is here.
        */}
        <OpenFinancialYear suggestedYear={suggestedFinancialYear(periods.data)} />

        {periods.data && periods.data.length === 0 && (
          <p className="text-sm text-muted-foreground">
            There are no periods yet, so there is nothing to close. Open a financial year above and
            its periods appear here.
          </p>
        )}

        {period && (
          <div className="space-y-8">
            <div className="flex flex-wrap items-end gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="close-period">Period</Label>
                <Select
                  id="close-period"
                  value={period.id}
                  onChange={(event) => {
                    const params = new URLSearchParams(searchParams);
                    params.set('periodId', event.target.value);
                    setSearchParams(params, { replace: true });
                  }}
                >
                  {(periods.data ?? []).map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {formatDayRange(candidate.periodStart, candidate.periodEnd)}
                      {candidate.fiscalYear === null
                        ? ''
                        : ` — ${describeFinancialYear(candidate.fiscalYear)}`}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-wrap items-center gap-2 pb-2">
                <Badge variant={PERIOD_STATUS_VARIANT[period.status]}>
                  {PERIOD_STATUS_WORD[period.status]}
                </Badge>
                {period.lockedAt && (
                  <span className="text-sm text-muted-foreground">
                    Locked {formatDayLong(period.lockedAt)}
                  </span>
                )}
                {/*
                  FR-144, surfaced rather than buried in the audit trail. A
                  reopened period's figures were reported once and then
                  changed, and anyone reading this screen — or a statement
                  drawn from it — is entitled to know that before they rely on
                  it. The reason is shown, not merely the fact.
                */}
                {period.reopenedAt && (
                  <span className="text-sm text-muted-foreground">
                    Reopened {formatDayLong(period.reopenedAt)}
                    {period.reopenReason ? ` — ${period.reopenReason}` : ''}
                  </span>
                )}
              </div>
            </div>

            {endsItsFinancialYear(period) && <YearEnd period={period} />}

            {/* Keyed by period so switching periods resets every piece of
                local state on the workspace — a half-typed skip reason
                must not follow the user to a different period's close. */}
            <CloseWorkspace key={period.id} period={period} />
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}

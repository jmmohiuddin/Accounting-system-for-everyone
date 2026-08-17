import { CalendarRange } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { ControlMessage } from '@/components/ui/control-message';
import { EmptyState } from '@/components/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { formatMoney, NOT_MEANINGFUL } from '@/lib/format-money';
import {
  containerQueryRoot,
  focusRing,
  microFeedback,
  resolveInteractivity,
  type ControlStateProps,
} from '@/components/ui/component-state';

/**
 * Schedule Table — Document 8 §6.3.
 *
 * Depreciation, amortization, loan repayment. **Posted rows visually
 * distinct from scheduled rows.**
 *
 * ── How "posted" and "scheduled" are distinguished ──────────────────────
 *
 * Not by colour, and not by an icon. A schedule is the one table where
 * mistaking a projection for a fact is a real financial error — a founder
 * who reads next March's depreciation as already booked will close on the
 * wrong number — so the distinction is carried three ways at once, any one
 * of which survives alone:
 *
 * 1. **The word.** Every row carries a `Badge` reading "Posted" or
 *    "Scheduled". This is the primary carrier (A-03/D6/§17: an icon or a
 *    tint never means anything on its own in a financial context, and means
 *    nothing at all on a black-and-white printout).
 * 2. **The rule.** A posted row has a solid separator; a scheduled row has
 *    a dashed one. Dashed is the long-standing visual grammar for
 *    provisional, and it prints.
 * 3. **The weight.** Posted figures are `font-medium` in `--foreground`;
 *    scheduled figures are regular weight in `--muted-foreground`. Both
 *    clear 4.5:1 in both themes (A-09) — a scheduled figure is quieter,
 *    never unreadable.
 *
 * Only a posted row is drillable — to its journal entry. A scheduled row
 * has no entry to open yet, so it renders as read-only text rather than as
 * a disabled button, for the same reason as in `AgingMatrix`: a dimmed
 * control promises a destination that does not exist.
 *
 * Amounts are the backend's exact fixed-2dp strings, formatted by
 * `formatMoney` and never recomputed here. No figure is coloured by sign
 * (C-01).
 */
export type ScheduleRowStatus = 'posted' | 'scheduled';

export interface ScheduleColumn {
  id: string;
  label: string;
  /**
   * `money` right-aligns and formats through `formatMoney` (T-01, N-01…N-05).
   * `text` and `date` are left-aligned and rendered exactly as given —
   * the API has already formatted them.
   */
  type?: 'money' | 'text' | 'date';
}

export interface ScheduleRow {
  id: string;
  /** "Year 1", "August 2026", "Instalment 7". Left-aligned row header. */
  periodLabel: string;
  status: ScheduleRowStatus;
  /** Display-ready posting date from the API. Shown on posted rows only. */
  postedLabel?: string;
  /**
   * Keyed by column id. For a money column, BOTH `null` and an absent key
   * render "not meaningful" (N-07) — a genuine zero must be stated as
   * `'0.00'`, because the component cannot tell "nothing happened this
   * period" from "we could not work this out" and must never guess the
   * flattering one.
   */
  values: Record<string, string | null | undefined>;
}

export interface ScheduleTableProps extends ControlStateProps {
  /** A-06: real `<caption>` text. "Depreciation on the delivery van." */
  caption: string;
  summary?: string;
  /** Header for the first column — "Period", "Instalment". */
  periodLabel: string;
  columns: ScheduleColumn[];
  rows: ScheduleRow[];
  /** Totals row, keyed by column id. Rendered with the double rule (T-04). */
  totals?: Record<string, string | null>;
  /** Drill a posted row through to its journal entry. */
  onRowSelect?: (row: { id: string }) => void;
  className?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
}

/**
 * N-07: a figure that could not be computed renders as "not meaningful" —
 * never `0`, never `∞`, never `—`, never blank (FR-164).
 *
 * The bug this replaces was subtle and exactly the kind N-07 exists to
 * catch: `null` reached "not meaningful", but a MISSING key fell through to
 * `formatMoney('0.00')`. So a period whose depreciation the backend could
 * not compute — the field simply absent from the payload — rendered as a
 * confident `৳ 0.00`, and a founder reading it would have closed the month
 * on a figure the system never actually had. An absent money figure and a
 * zero money figure are different facts; only the caller knows which it
 * meant, so a genuine zero must be SAID (`'0.00'`) rather than left out.
 *
 * A non-money column keeps rendering an absent value as blank: an empty
 * text cell is an empty text cell, not a suppressed number.
 */
function renderValue(column: ScheduleColumn, raw: string | null | undefined): string {
  if (raw === null) return NOT_MEANINGFUL;
  if (column.type === 'money') return raw === undefined ? NOT_MEANINGFUL : formatMoney(raw);
  return raw ?? '';
}

const STATUS_WORD: Record<ScheduleRowStatus, string> = {
  posted: 'Posted',
  scheduled: 'Scheduled',
};

export function ScheduleTable({
  caption,
  summary,
  periodLabel,
  columns,
  rows,
  totals,
  onRowSelect,
  disabled,
  readOnly,
  loading,
  error,
  className,
  emptyTitle = 'No schedule yet',
  emptyDescription = 'Once this asset or loan has a schedule, each period will appear here — what has been posted and what is still to come.',
  emptyActionLabel,
  onEmptyAction,
}: ScheduleTableProps) {
  const baseId = React.useId();
  const summaryId = `${baseId}-schedule-summary`;
  const errorId = `${baseId}-schedule-error`;
  const readOnlyId = `${baseId}-schedule-readonly`;
  const { isDisabled, isReadOnly } = resolveInteractivity({ disabled, readOnly, loading });
  const drillable = Boolean(onRowSelect) && !isReadOnly && !isDisabled && !loading;

  if (loading) {
    return (
      <div className={cn('flex flex-col gap-2', className)} aria-busy="true" aria-label={caption}>
        {[0, 1, 2, 3, 4].map((row) => (
          <Skeleton key={row} className="h-11 w-full" />
        ))}
      </div>
    );
  }

  if (rows.length === 0 || columns.length === 0) {
    return (
      <div className={className}>
        <EmptyState
          icon={CalendarRange}
          title={emptyTitle}
          description={emptyDescription}
          actionLabel={emptyActionLabel}
          onAction={onEmptyAction}
        />
      </div>
    );
  }

  const headCell =
    'sticky top-0 z-10 bg-background px-3 py-2 text-xs font-semibold text-muted-foreground ' +
    '[@container_(min-width:56rem)]:px-4';

  const postedCount = rows.filter((row) => row.status === 'posted').length;

  return (
    <div className={cn('flex flex-col gap-2', containerQueryRoot, className)}>
      {/*
        The legend sits above the table and stacks in a narrow container,
        going inline once there is room — the component's own width decides,
        not the window's (§5).
      */}
      <div className="flex flex-col gap-1 [@container_(min-width:40rem)]:flex-row [@container_(min-width:40rem)]:items-baseline [@container_(min-width:40rem)]:justify-between">
        {summary && (
          <p id={summaryId} className="text-xs text-muted-foreground">
            {summary}
          </p>
        )}
        <p className="text-xs tabular-nums lining-nums text-muted-foreground">
          {postedCount} of {rows.length} periods posted
        </p>
      </div>

      <div
        className={cn('relative w-full overflow-x-auto', isDisabled && 'opacity-50')}
        tabIndex={0}
        role="region"
        aria-label={caption}
      >
        <table
          className="w-full caption-bottom border-collapse text-sm"
          aria-describedby={summary ? summaryId : undefined}
        >
          <caption className="mt-2 text-left text-xs text-muted-foreground">{caption}</caption>
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className={cn(headCell, 'sticky left-0 z-20 text-left')}>
                {periodLabel}
              </th>
              <th scope="col" className={cn(headCell, 'text-left')}>
                Status
              </th>
              {columns.map((column) => (
                <th
                  key={column.id}
                  scope="col"
                  className={cn(headCell, column.type === 'money' ? 'text-right' : 'text-left')}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {rows.map((row) => {
              const isPosted = row.status === 'posted';
              const canOpen = drillable && isPosted;

              return (
                <tr
                  key={row.id}
                  className={cn(
                    // Distinction #2: solid rule for fact, dashed for
                    // projection. Prints correctly in black and white.
                    'border-b',
                    isPosted ? 'border-solid border-border' : 'border-dashed border-border',
                    microFeedback,
                    canOpen && 'hover:bg-muted/50',
                  )}
                >
                  <th
                    scope="row"
                    className={cn(
                      'sticky left-0 z-10 bg-background px-3 py-2 text-left text-sm',
                      '[@container_(min-width:56rem)]:px-4',
                      // Distinction #3: weight and ink.
                      isPosted
                        ? 'font-medium text-foreground'
                        : 'font-normal text-muted-foreground',
                    )}
                  >
                    {canOpen ? (
                      <button
                        type="button"
                        onClick={() => onRowSelect?.({ id: row.id })}
                        aria-label={`${row.periodLabel}, posted${
                          row.postedLabel ? ` ${row.postedLabel}` : ''
                        } — open the entry`}
                        className={cn(
                          'inline-flex min-h-11 items-center rounded-sm px-1 text-left',
                          'underline-offset-4 hover:underline focus-visible:underline',
                          focusRing,
                        )}
                      >
                        <span aria-hidden="true">{row.periodLabel}</span>
                      </button>
                    ) : (
                      <span className="inline-flex min-h-11 items-center px-1">
                        {row.periodLabel}
                      </span>
                    )}
                  </th>

                  <td className={cn('px-3 py-2', '[@container_(min-width:56rem)]:px-4')}>
                    {/* Distinction #1, and the only one that carries meaning
                        on its own: the word. */}
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <Badge variant={isPosted ? 'secondary' : 'outline'}>
                        {STATUS_WORD[row.status]}
                      </Badge>
                      {isPosted && row.postedLabel && (
                        <span className="text-xs text-muted-foreground">{row.postedLabel}</span>
                      )}
                    </span>
                  </td>

                  {columns.map((column) => (
                    <td
                      key={column.id}
                      className={cn(
                        'px-3 py-2',
                        '[@container_(min-width:56rem)]:px-4',
                        column.type === 'money'
                          ? 'text-right tabular-nums lining-nums'
                          : 'text-left tabular-nums lining-nums',
                        isPosted
                          ? 'font-medium text-foreground'
                          : 'font-normal text-muted-foreground',
                      )}
                    >
                      {renderValue(column, row.values[column.id])}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>

          {totals && (
            <tfoot>
              {/* T-04: 1.5px rule above, double rule below. */}
              <tr className="border-t-2 border-foreground">
                <th
                  scope="row"
                  className={cn(
                    'sticky left-0 z-10 bg-background px-3 py-2 text-left text-sm font-semibold text-foreground',
                    '[@container_(min-width:56rem)]:px-4',
                  )}
                >
                  Total
                </th>
                <td
                  className={cn(
                    'border-b-4 border-double border-foreground px-3 py-2',
                    '[@container_(min-width:56rem)]:px-4',
                  )}
                />
                {columns.map((column) => (
                  <td
                    key={column.id}
                    className={cn(
                      'border-b-4 border-double border-foreground px-3 py-2 font-semibold tabular-nums lining-nums text-foreground',
                      '[@container_(min-width:56rem)]:px-4',
                      column.type === 'money' ? 'text-right' : 'text-left',
                    )}
                  >
                    {renderValue(column, totals[column.id])}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {isReadOnly && !error && (
        <ControlMessage id={readOnlyId} tone="readOnly">
          The schedule as it stands. Opening a posted period&apos;s entry is an editor&apos;s view.
        </ControlMessage>
      )}
      {error && (
        <ControlMessage id={errorId} tone="error">
          {error}
        </ControlMessage>
      )}
    </div>
  );
}

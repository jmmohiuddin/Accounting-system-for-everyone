import { CalendarClock } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';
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
 * Aging Matrix — Document 8 §6.3.
 *
 * AR and AP aging: party × bucket, **every cell drillable**.
 *
 * ── Every figure is a drill-through target (T-07) ───────────────────────
 *
 * An aging figure that cannot be opened is an accusation without evidence.
 * "Rafiq Electronics, 61–90 days, ৳ 82,500" is only actionable if one click
 * shows *which* invoices. So each cell that HAS a figure renders a real
 * `<button>` — cursor, underline on hover AND on focus (never hover-only,
 * A-05), reachable by keyboard, with an accessible name that names the
 * party, the bucket and the amount rather than announcing "button, 82,500".
 *
 * That includes a stated `৳ 0.00`. A zero is a claim, and it is the claim a
 * reader most wants to check when they expected a figure to be there; a
 * zero that cannot be opened is the one number in the table they have to
 * take on faith.
 *
 * ── Read-only vs a non-drillable cell (§6.4) ────────────────────────────
 *
 * These are the same treatment for the same reason, and neither is
 * "disabled":
 *
 * - `readOnly` — a Viewer, or a printed/exported copy. Every figure renders
 *   at FULL contrast as plain text. Nothing is dimmed and nothing is
 *   greyed, because a dimmed figure is a figure the reader will mistrust,
 *   and a Viewer looking at an aging report is doing exactly the job the
 *   report exists for.
 * - A cell the backend could not compute renders "not meaningful" as plain
 *   text, not as a disabled button. There is no "not right now" about it —
 *   there is simply no figure, so there is nothing behind it to open.
 *   Rendering it as a dimmed control would promise a drill-through that
 *   does not exist.
 *
 * ── Numbers ────────────────────────────────────────────────────────────
 *
 * Amounts arrive as the backend's exact fixed-2dp strings and go through
 * `formatMoney` untouched (N-01…N-05). A cell that genuinely cannot be
 * computed passes `null` and renders "not meaningful" — never `0`, never a
 * dash, never blank (N-07/FR-164). And per C-01 no figure here is ever
 * coloured by sign: an overdue balance says "overdue" in the column header,
 * it does not go red.
 */
export interface AgingBucket {
  id: string;
  /** "Current", "1–30 days", "31–60 days", "61–90 days", "Over 90 days". */
  label: string;
}

export interface AgingCell {
  /** Backend fixed-2dp string, or `null` where the figure is not meaningful. */
  amount: string | null;
  /** Number of documents behind the figure, if known. Shown as text. */
  count?: number;
}

export interface AgingRow {
  partyId: string;
  partyName: string;
  /**
   * Keyed by `AgingBucket.id`. A missing key renders "not meaningful", NOT
   * `৳ 0.00` — send `{ amount: '0.00' }` to assert a genuine zero (N-07).
   */
  cells: Record<string, AgingCell | undefined>;
  /** Row total, as a backend fixed-2dp string. */
  total: string | null;
}

export interface AgingMatrixProps extends ControlStateProps {
  /** A-06: real `<caption>` text. "Money owed to us, by how late it is." */
  caption: string;
  /** A-06: `summary`-equivalent prose for a structure that is not obvious. */
  summary?: string;
  /** Column header for the first column — "Customer" or "Supplier". */
  partyLabel: string;
  buckets: AgingBucket[];
  rows: AgingRow[];
  /** Column totals, keyed by bucket id. Backend strings. */
  columnTotals?: Record<string, string | null>;
  /** The grand total. Backend string. */
  grandTotal?: string | null;
  /**
   * Drill-through. Omit it and every cell renders as read-only text — which
   * is the honest rendering when there is nowhere to drill to.
   */
  onCellSelect?: (selection: { partyId: string; bucketId: string }) => void;
  className?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
}

/**
 * N-07: `null` OR an absent cell → "not meaningful". Anything else goes
 * through `formatMoney` (N-01…N-05).
 *
 * The `?? '0.00'` this replaces was a silent zero. A party×bucket the
 * backend did not send is a figure the component was never given, and
 * printing `৳ 0.00` there tells the reader "this customer owes nothing in
 * this bucket" on no evidence at all — in an aging report, the one place a
 * confident zero directly stops someone chasing a debt. A bucket that
 * genuinely holds nothing is sent as `{ amount: '0.00' }`, which still
 * renders `৳ 0.00`; the difference is that somebody asserted it.
 */
function renderAmount(amount: string | null | undefined): string {
  if (amount === null || amount === undefined) return NOT_MEANINGFUL;
  return formatMoney(amount);
}

export function AgingMatrix({
  caption,
  summary,
  partyLabel,
  buckets,
  rows,
  columnTotals,
  grandTotal,
  onCellSelect,
  disabled,
  readOnly,
  loading,
  error,
  className,
  emptyTitle = 'Nothing outstanding',
  emptyDescription = 'Once there are unpaid invoices, they will appear here grouped by how late they are.',
  emptyActionLabel,
  onEmptyAction,
}: AgingMatrixProps) {
  const baseId = React.useId();
  const summaryId = `${baseId}-aging-summary`;
  const errorId = `${baseId}-aging-error`;
  const readOnlyId = `${baseId}-aging-readonly`;
  const { isDisabled, isReadOnly } = resolveInteractivity({ disabled, readOnly, loading });
  const drillable = Boolean(onCellSelect) && !isReadOnly && !isDisabled && !loading;

  if (loading) {
    return (
      <div className={cn('flex flex-col gap-2', className)} aria-busy="true" aria-label={caption}>
        {[0, 1, 2, 3].map((row) => (
          <Skeleton key={row} className="h-11 w-full" />
        ))}
      </div>
    );
  }

  if (rows.length === 0 || buckets.length === 0) {
    return (
      <div className={className}>
        <EmptyState
          icon={CalendarClock}
          title={emptyTitle}
          description={emptyDescription}
          actionLabel={emptyActionLabel}
          onAction={onEmptyAction}
        />
      </div>
    );
  }

  // T-02: `text-xs`, muted, 600 weight. T-01: money right, text left.
  const headCell =
    'sticky top-0 z-10 bg-background px-3 py-2 text-xs font-semibold text-muted-foreground';

  return (
    <div className={cn('flex flex-col gap-2', containerQueryRoot, className)}>
      {summary && (
        <p id={summaryId} className="text-xs text-muted-foreground">
          {summary}
        </p>
      )}

      {/*
        R-01: on a narrow screen this scrolls horizontally with a frozen first
        column. It is never truncated with an ellipsis and never silently
        drops a bucket — a figure the reader cannot see is worse than a figure
        they must scroll to.
      */}
      <div
        className={cn('relative w-full overflow-x-auto', isDisabled && 'opacity-50')}
        // A-10: horizontal scrolling is what makes 200% zoom survivable here.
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
              <th
                scope="col"
                className={cn(
                  headCell,
                  'sticky left-0 z-20 text-left',
                  // §5: 12px cell padding in a narrow container, 16px once
                  // the matrix has room — decided by the component's own
                  // width, because this same matrix appears in the main
                  // report column and in a narrow dashboard panel.
                  '[@container_(min-width:56rem)]:px-4',
                )}
              >
                {partyLabel}
              </th>
              {buckets.map((bucket) => (
                <th
                  key={bucket.id}
                  scope="col"
                  className={cn(headCell, 'text-right', '[@container_(min-width:56rem)]:px-4')}
                >
                  {bucket.label}
                </th>
              ))}
              <th
                scope="col"
                className={cn(headCell, 'text-right', '[@container_(min-width:56rem)]:px-4')}
              >
                Total
              </th>
            </tr>
          </thead>

          <tbody>
            {rows.map((row) => (
              // T-03: row separators only. No zebra striping, no vertical rules.
              <tr key={row.partyId} className="border-b border-border">
                <th
                  scope="row"
                  className={cn(
                    'sticky left-0 z-10 bg-background px-3 py-2 text-left text-sm font-medium text-foreground',
                    '[@container_(min-width:56rem)]:px-4',
                  )}
                >
                  {row.partyName}
                </th>

                {buckets.map((bucket) => {
                  const cell = row.cells[bucket.id];
                  const display = renderAmount(cell?.amount);
                  // T-07: EVERY figure cell is a drill-through target — a
                  // stated zero included. "Nothing in 61–90 days" is a claim
                  // the reader is entitled to check, and it is the claim
                  // they most want to check when they were expecting
                  // something there; a zero that cannot be opened is the one
                  // figure in the table you have to take on trust.
                  //
                  // "Not meaningful" stays inert, and that is not an
                  // exception to T-07: there is no figure, so there are no
                  // entries behind it to open. A control that promised a
                  // destination which does not exist would be worse than
                  // plain text.
                  const hasAFigureBehindIt = cell?.amount !== null && cell?.amount !== undefined;

                  return (
                    <td
                      key={bucket.id}
                      className={cn(
                        'px-3 py-2 text-right tabular-nums lining-nums',
                        '[@container_(min-width:56rem)]:px-4',
                      )}
                    >
                      {drillable && hasAFigureBehindIt ? (
                        <button
                          type="button"
                          onClick={() =>
                            onCellSelect?.({ partyId: row.partyId, bucketId: bucket.id })
                          }
                          // A-02: names the party and the bucket, not just
                          // the figure — "button, 82,500" tells a screen
                          // reader user nothing about what they would open.
                          aria-label={`${row.partyName}, ${bucket.label}, ${display}${
                            cell?.count === undefined ? '' : `, ${cell.count} documents`
                          }`}
                          className={cn(
                            // T-07 + A-05: underlined on focus as well as on
                            // hover, so the affordance exists for a keyboard.
                            'inline-flex min-h-11 w-full items-center justify-end rounded-sm px-1',
                            'underline-offset-4 hover:underline focus-visible:underline',
                            'text-foreground',
                            microFeedback,
                            focusRing,
                          )}
                        >
                          <span aria-hidden="true">{display}</span>
                        </button>
                      ) : (
                        // Read-only, not disabled: full contrast, no
                        // affordance, nothing dimmed.
                        <span className="inline-flex min-h-11 items-center px-1 text-foreground">
                          {display}
                        </span>
                      )}
                    </td>
                  );
                })}

                <td
                  className={cn(
                    'px-3 py-2 text-right font-semibold tabular-nums lining-nums text-foreground',
                    '[@container_(min-width:56rem)]:px-4',
                  )}
                >
                  {renderAmount(row.total)}
                </td>
              </tr>
            ))}
          </tbody>

          {(columnTotals || grandTotal !== undefined) && (
            <tfoot>
              {/* T-04: 1.5px rule above a subtotal row; a double rule under
                  the grand total. The double underline is the convention
                  that tells an accountant "this is final". */}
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
                {buckets.map((bucket) => (
                  <td
                    key={bucket.id}
                    className={cn(
                      'border-b-4 border-double border-foreground px-3 py-2 text-right font-semibold tabular-nums lining-nums text-foreground',
                      '[@container_(min-width:56rem)]:px-4',
                    )}
                  >
                    {renderAmount(columnTotals?.[bucket.id] ?? null)}
                  </td>
                ))}
                <td
                  className={cn(
                    'border-b-4 border-double border-foreground px-3 py-2 text-right font-semibold tabular-nums lining-nums text-foreground',
                    '[@container_(min-width:56rem)]:px-4',
                  )}
                >
                  {renderAmount(grandTotal ?? null)}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {isReadOnly && !error && (
        <ControlMessage id={readOnlyId} tone="readOnly">
          Figures only — opening a balance to see the invoices behind it is an editor&apos;s view.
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

import { useId, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { StatementFigureDto } from '@nfos/shared';
import { cn } from '@/lib/utils';
import { resolveInteractivity, type ControlStateProps } from '@/components/ui/component-state.js';
import { NOT_MEANINGFUL, formatMoney, formatSignedMoney } from '@/lib/format-money.js';
import { presentStatementFigure } from './statement-format.js';
import { useStatementMode } from './statement-mode.js';
import './statement-print.css';

/**
 * The Statement Table — the shared rendering for the Balance Sheet, the
 * Income Statement, the Statement of Retained Earnings and the Trial
 * Balance (Document 8 §6.3, §7.1, §7.2).
 *
 * It is a real `<table>` with `<th scope>`, a `<caption>` and a structural
 * summary (A-06), because screen-reader users are among the people worst
 * served by accounting software and a grid of `<div>`s is how that happens.
 *
 * It renders figures; it never computes one. Every monetary string it shows
 * in a current or comparative column is the API's own `display` field with
 * currency typography added (see `statement-format.ts`) — the parentheses
 * convention is the backend's decision and is not re-taken here. The one
 * column formatted from `value` is the variance column, and that is N-03a:
 * a change is signed, never bracketed.
 *
 * ── Two column modes ────────────────────────────────────────────────────
 *
 * FIGURE MODE (`amountLabel`) is the three primary statements: one
 * `StatementFigureDto` per row carries the current period, the comparative
 * and the variance, and the table lays out up to three columns from it.
 *
 * PLAIN MODE (`moneyColumnLabels`) is the Trial Balance, whose debit and
 * credit columns are magnitudes with no sign to bracket and which the API
 * ships as bare `MoneyString`s with no `display` beside them. Those are
 * formatted with `formatMoney` — the same typography, reached the only way
 * available for a figure the backend did not pre-render.
 *
 * Rules implemented, by number:
 *
 *  T-01  text left, money right, quantities right
 *  T-02  headers `text-xs`, `--muted-foreground`, weight 600
 *  T-03  row separators only — no vertical rules, no zebra
 *  T-04  subtotal = 1.5px rule above + bold; grand total = DOUBLE RULE below
 *  T-05  section headers use `--muted` fill and bold
 *  T-06  22px indent marks a component of the line above
 *  T-07  every figure cell is a keyboard-reachable drill-through target
 *  T-08  sticky header
 *  R-01  horizontal scroll with a frozen first column on a phone
 *  N-01  `tabular-nums` on every monetary figure
 *  N-02  money right-aligned, always
 *  N-03a variance column signed, not parenthesised
 *  N-07  an uncomputable figure says "not meaningful"
 *  C-01  no figure is coloured by its sign — a loss is a fact, not an error
 */

export type StatementRowKind = 'section' | 'line' | 'subtotal' | 'total';

export interface StatementRow {
  key: string;
  kind: StatementRowKind;
  /** The left-hand label, in the reader's vocabulary. */
  label: string;
  /** Secondary content after the label — "· goes to the Balance Sheet", or
   * an "Abnormal" badge with its explanation. Never colour on its own
   * (D6): anything flagged here carries the word as well. */
  note?: ReactNode;
  /** Rendered before the label in Accounting mode only (§2.1). */
  accountCode?: string | null;
  /** T-06: a 22px indent, marking this line as a component of the line
   * above (accumulated depreciation under cost). */
  indent?: boolean;
  /** FIGURE MODE. Absent on a section header and on a label-only row. */
  figure?: StatementFigureDto | null;
  /** PLAIN MODE: one bare `MoneyString` per `moneyColumnLabels` entry.
   * `null` leaves that cell empty — a closing-balance row has a running
   * balance and no movement of its own, and printing a zero there would
   * claim a movement that did not happen. */
  moneyValues?: readonly (string | null)[];
  /** An already-formatted non-money value for the extra column — a
   * percentage, a count, an account type. Right-aligned (T-01). */
  extra?: string | null;
  /**
   * D3 / FR-158 / T-07: where this figure's underlying entries live.
   * Supplied for lines AND for subtotals and totals, because "every number
   * is traceable" is not satisfied by tracing only the leaves.
   */
  drillTo?: string | null;
  /**
   * T-07 for the change column, which `drillTo` cannot serve: the entries
   * behind a MOVEMENT are the ones dated between the comparative date and
   * the current one, which is a different set from the entries behind
   * either balance. A page that has somewhere honest to send the reader
   * supplies it here; where it has none the cell stays plain text rather
   * than linking to a destination that shows the wrong entries.
   */
  varianceDrillTo?: string | null;
}

/**
 * §6.4 requires every component to ship its states. `disabled` is
 * deliberately not among them: "not right now" is a thing a control can be,
 * and a statement is content — the page's date inputs and export buttons
 * carry that state, the figures do not.
 */
export interface StatementTableProps extends Omit<ControlStateProps, 'disabled'> {
  /** A-06: the `<caption>`. Screen-reader-only on screen (the page heading
   * already says it); visible in print, where a detached page would
   * otherwise carry an unlabelled table. */
  caption: string;
  /** A-06: a plain-language description of the structure, for the cases
   * where it is not obvious — which is most statements. */
  summary?: string;
  /** Header of the first column. */
  rowHeaderLabel?: string;
  /** FIGURE MODE: header of the current-period column — a date or period. */
  amountLabel?: string;
  /** §7.2: the comparative sits to the RIGHT of the current period. Pass
   * null when none was requested; the column, and the variance column that
   * follows it, are then not rendered at all. */
  comparativeLabel?: string | null;
  /** §7.2: variance LAST. N-03a requires the word "Change". */
  varianceLabel?: string;
  /** PLAIN MODE: one column per label, values from `row.moneyValues`. */
  moneyColumnLabels?: readonly string[];
  /** An optional extra column after the money columns — "% of sales". */
  extraLabel?: string | null;
  rows: StatementRow[];
  /** R-01: the table never shrinks below this, it scrolls. A figure the
   * user cannot see is worse than a figure they must scroll to. */
  minWidthClassName?: string;
  /**
   * T-08: the scroll region's height cap. It exists only so the sticky
   * header has something to stick to — `overflow-x: auto` computes
   * `overflow-y` to `auto` as well, making this element the scroll
   * container, and a container of unbounded height never scrolls
   * vertically, so `top: 0` would never engage. Reset to none in print.
   */
  maxHeightClassName?: string;
  className?: string;
  /**
   * §11.3: what the table says when it has no rows. The columns and the
   * caption stay — a reader who filtered a statement down to nothing needs
   * to see that the statement is still there. Defaults to a neutral
   * sentence; a page that knows whether the report itself is empty or the
   * filters emptied it should pass the better one.
   */
  empty?: ReactNode;
}

/** T-02. */
const HEAD_CLASS = 'px-2 py-2 align-bottom text-xs font-semibold text-muted-foreground';

/** The frozen first column (R-01). It needs an opaque fill of its own or
 * the scrolled figures show through it. */
const FROZEN_CELL = 'sticky left-0 z-10 bg-card';

function ruleClassFor(kind: StatementRowKind): string {
  switch (kind) {
    case 'subtotal':
      // T-04: 1.5px rule above, bold.
      return 'statement-rule-subtotal border-t-[1.5px] border-t-foreground font-semibold';
    case 'total':
      // T-04: the grand total's DOUBLE RULE below. Not decoration — it is
      // the convention that tells an accountant "this is final". 4px is the
      // smallest width at which a double border renders as two lines.
      return (
        'statement-rule-total border-t-[1.5px] border-t-foreground ' +
        'border-b-4 border-b-foreground [border-bottom-style:double] font-semibold'
      );
    case 'line':
      // T-03: a row separator, and nothing else. No vertical rule, no zebra.
      return 'border-b border-border';
    default:
      return '';
  }
}

interface MoneyColumn {
  key: string;
  label: string;
  textOf: (row: StatementRow) => string;
  /** T-07: where this column's cell sends the reader, or null for a cell
   * that is plain text. A balance column drills to the entries behind the
   * balance; a change column has a different set of entries behind it and
   * so takes its destination from `varianceDrillTo`, which most pages have
   * nowhere honest to point. */
  drillOf: (row: StatementRow) => string | null;
}

function buildMoneyColumns(props: StatementTableProps): MoneyColumn[] {
  if (props.moneyColumnLabels) {
    return props.moneyColumnLabels.map((label, index) => ({
      key: `money-${index}`,
      label,
      textOf: (row) => {
        const value = row.moneyValues?.[index];
        return value === undefined || value === null ? '' : formatMoney(value);
      },
      drillOf: (row) => row.drillTo ?? null,
    }));
  }

  const columns: MoneyColumn[] = [
    {
      key: 'amount',
      label: props.amountLabel ?? '',
      textOf: (row) => (row.figure ? presentStatementFigure(row.figure.display) : ''),
      drillOf: (row) => row.drillTo ?? null,
    },
  ];

  if (props.comparativeLabel !== null && props.comparativeLabel !== undefined) {
    columns.push({
      key: 'comparative',
      label: props.comparativeLabel,
      textOf: (row) => {
        if (!row.figure) return '';
        // N-07: null here means the backend had no comparative for this
        // line — never a zero, which would read as "unchanged".
        return row.figure.comparativeDisplay === null
          ? NOT_MEANINGFUL
          : presentStatementFigure(row.figure.comparativeDisplay);
      },
      drillOf: (row) => row.drillTo ?? null,
    });
    columns.push({
      key: 'variance',
      label: props.varianceLabel ?? 'Change',
      textOf: (row) => {
        if (!row.figure) return '';
        // N-03a: the ONE exception to the parentheses rule. The API's
        // `varianceDisplay` is bracketed like every other figure, and
        // bracketed here it would read as a negative BALANCE rather than a
        // decrease — the opposite of what happened. Signed from `variance`.
        return row.figure.variance === null
          ? NOT_MEANINGFUL
          : formatSignedMoney(row.figure.variance);
      },
      // T-07 wants every figure cell traceable, and a change IS traceable —
      // to the entries dated between the two columns, which is not where
      // either balance's `drillTo` points. A page that can name that
      // destination supplies `varianceDrillTo`; today none can, because the
      // Journal screen takes no date range in its URL, so the honest result
      // is plain text rather than a link to the wrong entries.
      drillOf: (row) => row.varianceDrillTo ?? null,
    });
  }

  return columns;
}

/** §11.4: a placeholder row per column, so the shape of what is coming is
 * visible while it comes. Never a spinner over a blank area. */
function LoadingRows({ columnCount }: { columnCount: number }) {
  return (
    <>
      {[0, 1, 2].map((row) => (
        <tr key={row} className="border-b border-border">
          {Array.from({ length: columnCount }).map((_, column) => (
            <td key={column} className="px-2 py-2">
              <div
                className={cn(
                  'h-4 rounded bg-muted motion-safe:animate-pulse',
                  column === 0 ? 'w-40' : 'ml-auto w-24',
                )}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function StatementTable(props: StatementTableProps) {
  const {
    caption,
    summary,
    rowHeaderLabel = '',
    extraLabel = null,
    rows,
    minWidthClassName = 'min-w-[640px]',
    maxHeightClassName = 'max-h-[70vh]',
    className,
    empty = 'Nothing to show here.',
    loading,
    error,
    readOnly,
  } = props;

  const { showAccountCodes } = useStatementMode();
  const moneyColumns = buildMoneyColumns(props);
  const columnCount = 1 + moneyColumns.length + (extraLabel ? 1 : 0);
  // §6.4, resolved through the shared helper so this table draws the same
  // distinction every other primitive does. Read-only does NOT take the
  // drill-through away: read-only means "changing this is not yours to
  // do", and tracing a figure changes nothing.
  const { isReadOnly } = resolveInteractivity({
    ...(readOnly ? { readOnly } : {}),
    ...(loading ? { loading } : {}),
  });
  const errorId = useId();
  // A failure is never presented as an empty report, and figures that are
  // still arriving are never presented as figures.
  const bodyRows = error || loading ? [] : rows;

  return (
    // R-01: scrolls horizontally on a phone. Never truncated with an
    // ellipsis, never silently dropping a column.
    <div
      className={cn('statement-scroll w-full overflow-x-auto', maxHeightClassName, className)}
      aria-busy={loading ? true : undefined}
    >
      <table
        className={cn('statement-table w-full caption-top text-sm', minWidthClassName)}
        // §6.4: read-only is announced, not drawn — the figures stay at
        // full contrast, because a dimmed statement reads as broken rather
        // than as scoped.
        aria-readonly={isReadOnly ? true : undefined}
        aria-describedby={error ? errorId : undefined}
      >
        <caption className="statement-caption sr-only">
          {summary ? `${caption}. ${summary}` : caption}
        </caption>
        <thead>
          {/* T-08: sticky header on any table that can exceed one screen. */}
          <tr className="border-b border-border">
            <th scope="col" className={cn(HEAD_CLASS, 'text-left', FROZEN_CELL, 'top-0 z-20')}>
              {rowHeaderLabel}
            </th>
            {moneyColumns.map((column) => (
              // N-02: money right-aligned, always — header included.
              <th
                key={column.key}
                scope="col"
                className={cn(HEAD_CLASS, 'sticky top-0 bg-card text-right')}
              >
                {column.label}
              </th>
            ))}
            {extraLabel ? (
              <th scope="col" className={cn(HEAD_CLASS, 'sticky top-0 bg-card text-right')}>
                {extraLabel}
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {/* §6.4's three data states, in the order that matters. */}
          {error ? (
            <tr>
              <td colSpan={columnCount} className="px-2 py-6 text-sm text-destructive">
                {/* §11.2: inline, re-readable, and tied to the table it
                    describes rather than announced once in a toast. */}
                <p id={errorId} role="alert">
                  {error}
                </p>
              </td>
            </tr>
          ) : loading ? (
            <LoadingRows columnCount={columnCount} />
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={columnCount} className="px-2 py-6 text-sm text-muted-foreground">
                {empty}
              </td>
            </tr>
          ) : null}

          {bodyRows.map((row) => {
            if (row.kind === 'section') {
              return (
                <tr key={row.key} className="statement-row-section">
                  {/* T-05: `--muted` fill and bold. `colgroup` scope is the
                      honest answer — this heading governs the rows beneath
                      it, not the row it sits on. */}
                  <th
                    scope="colgroup"
                    colSpan={columnCount}
                    className="statement-section-cell bg-muted px-2 py-1.5 text-left text-sm font-semibold text-foreground"
                  >
                    {row.label}
                  </th>
                </tr>
              );
            }

            const rule = ruleClassFor(row.kind);
            const drillLabel = `${row.label} — show the entries behind this figure`;

            return (
              <tr key={row.key} className={`statement-row-${row.kind}`}>
                <th
                  scope="row"
                  className={cn(
                    'px-2 py-1.5 text-left align-top font-normal',
                    // T-06: 22px past the cell's own 8px padding.
                    row.indent && 'pl-[calc(0.5rem+22px)]',
                    FROZEN_CELL,
                    rule,
                  )}
                >
                  {showAccountCodes && row.accountCode ? (
                    <span className="mr-2 font-mono text-xs tabular-nums text-muted-foreground">
                      {row.accountCode}
                    </span>
                  ) : null}
                  {row.label}
                  {row.note ? (
                    <span className="ml-1.5 text-xs text-muted-foreground">{row.note}</span>
                  ) : null}
                </th>

                {moneyColumns.map((column) => {
                  const text = column.textOf(row);
                  const drillTo = text ? column.drillOf(row) : null;
                  return (
                    // N-01/N-02: tabular numerals, right-aligned. C-01: no
                    // colour by sign anywhere — a loss is a fact.
                    <td
                      key={column.key}
                      className={cn('px-2 py-1.5 text-right tabular-nums', rule)}
                    >
                      {drillTo ? (
                        // T-07: cursor, underline on hover, keyboard-
                        // reachable — a `<Link>` is focusable and activates
                        // on Enter without this component reimplementing a
                        // button.
                        <Link
                          to={drillTo}
                          aria-label={`${drillLabel} (${column.label})`}
                          className="cursor-pointer rounded-sm underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {text}
                        </Link>
                      ) : (
                        text
                      )}
                    </td>
                  );
                })}

                {extraLabel ? (
                  // T-01: quantities right.
                  <td className={cn('px-2 py-1.5 text-right tabular-nums', rule)}>
                    {row.extra ?? ''}
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

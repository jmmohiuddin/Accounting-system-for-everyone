import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Standard shadcn/ui Table primitives — the "Data Table" pattern in the
 * Design System is: compose these primitives with real row data. A heavier
 * sortable/paginated grid (e.g. via TanStack Table) is introduced only once
 * Phase 1+ has real data to sort (T-09) — building that abstraction
 * speculatively, with nothing to sort yet, would be exactly the over-
 * engineering the project has deliberately avoided at every prior stage.
 *
 * ── What this file is responsible for, and why ──────────────────────────
 *
 * Twenty-two files compose these primitives. Anything the primitives get
 * wrong is wrong twenty-two times, and anything they get right is right
 * twenty-two times without a single consumer being edited. So the Document 8
 * table rules live HERE, in the defaults, rather than in a checklist each
 * call site is trusted to have followed:
 *
 * - **A-06** — `TableHead` emits `scope="col"` on its own, and `Table`
 *   accepts `caption` / `summary` so a screen-reader user is told what the
 *   table is before they are told what is in it. The upstream
 *   `TableCaption` export stayed unused by every one of those twenty-two
 *   files, which is the usual fate of an accessibility affordance that has
 *   to be remembered: it is now a prop, so forgetting it is visible.
 * - **T-02** — column headers are `text-xs`, 600 weight, muted. Upstream
 *   inherited `text-sm`/500 from the table, which is Body size on a Caption
 *   role.
 * - **T-04** — `TableFooter` carries the 1.5px rule above and the DOUBLE
 *   rule below. Upstream shipped `bg-muted/50`, a grey wash, which is not
 *   the convention and reads as "disabled row" rather than "this is final".
 * - **T-08** — `stickyHeader` caps the scroll container's height. Without a
 *   cap the container never scrolls vertically, so a `sticky top-0` header
 *   has nothing to stick to and silently does nothing.
 * - **R-01 / N-01 / N-02** — `frozenFirstColumn` for phones, and a
 *   `numeric` prop on cells and headers.
 *
 * `numeric` is offered rather than inferred. A column of money and a column
 * of invoice NUMBERS look identical to a heuristic and want opposite
 * treatments, and guessing wrong on a financial table is worse than asking.
 */

export interface TableProps
  // `summary` is shadowed deliberately. The HTML attribute of that name is
  // obsolete — it was removed in HTML5 and no current screen reader surfaces
  // it — so keeping its `string` type would reserve the obvious name for a
  // thing that does nothing. Here it is real prose, rendered and wired up
  // with `aria-describedby`.
  extends Omit<React.TableHTMLAttributes<HTMLTableElement>, 'summary'> {
  /**
   * A-06: what this table is, in the reader's own words — "Money owed to
   * us, by how late it is." Rendered as a real `<caption>`, which is how a
   * screen reader names a table.
   */
  caption?: React.ReactNode;
  /**
   * A-06's "summary where the structure is non-obvious". Prose, associated
   * with the table via `aria-describedby` — the HTML `summary` attribute is
   * obsolete and no longer surfaced by any screen reader.
   */
  summary?: React.ReactNode;
  /**
   * T-08: sticky header for a table that can exceed one screen. This caps
   * the scroll container's height as well as pinning the header, because
   * one without the other does nothing at all.
   */
  stickyHeader?: boolean;
  /** Only meaningful with `stickyHeader`. The cap the header sticks within. */
  maxHeightClassName?: string;
  /**
   * R-01: on a phone a financial table scrolls sideways with its first
   * column frozen. It is never truncated with an ellipsis and never
   * silently drops columns — a figure the reader cannot see is worse than a
   * figure they must scroll to.
   */
  frozenFirstColumn?: boolean;
  /** Classes for the scroll container rather than the `<table>` itself. */
  containerClassName?: string;
}

const Table = React.forwardRef<HTMLTableElement, TableProps>(
  (
    {
      className,
      containerClassName,
      caption,
      summary,
      stickyHeader = false,
      maxHeightClassName = 'max-h-[70vh]',
      frozenFirstColumn = false,
      children,
      ...props
    },
    ref,
  ) => {
    const baseId = React.useId();
    const summaryId = `${baseId}-table-summary`;

    return (
      <div
        className={cn(
          'relative w-full overflow-auto',
          // Without a height cap there is no vertical scroll, and with no
          // vertical scroll `sticky top-0` is a no-op. This is the half of
          // T-08 that is easy to leave out and impossible to notice.
          stickyHeader && maxHeightClassName,
          containerClassName,
        )}
      >
        <table
          ref={ref}
          className={cn(
            'w-full caption-bottom text-sm',
            stickyHeader &&
              // An opaque fill is not optional: without it the scrolled rows
              // show through the pinned header. Override with
              // `[&_thead_th]:bg-card` on a table that sits on a Card.
              '[&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:z-10 [&_thead_th]:bg-background',
            frozenFirstColumn &&
              '[&_tr>*:first-child]:sticky [&_tr>*:first-child]:left-0 ' +
                '[&_tr>*:first-child]:z-10 [&_tr>*:first-child]:bg-background',
            // The corner cell is pinned on both axes, so it has to outrank
            // both the frozen column and the sticky header.
            stickyHeader && frozenFirstColumn && '[&_thead_tr>*:first-child]:z-20',
            className,
          )}
          aria-describedby={summary ? summaryId : undefined}
          {...props}
        >
          {/* A `<caption>` must be the table's first child, so it is
              rendered here rather than left to the caller's ordering. */}
          {(caption || summary) && (
            <TableCaption>
              {caption}
              {summary && (
                <span id={summaryId} className="mt-1 block text-xs">
                  {summary}
                </span>
              )}
            </TableCaption>
          )}
          {children}
        </table>
      </div>
    );
  },
);
Table.displayName = 'Table';

const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <thead ref={ref} className={cn('[&_tr]:border-b', className)} {...props} />
));
TableHeader.displayName = 'TableHeader';

const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tbody ref={ref} className={cn('[&_tr:last-child]:border-0', className)} {...props} />
));
TableBody.displayName = 'TableBody';

const TableFooter = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tfoot
    ref={ref}
    className={cn(
      // T-04. A 1.5px rule above and a DOUBLE rule below, and no fill at
      // all. The double underline is not decoration — it is the convention
      // that tells an accountant "this is final", and the grey wash it
      // replaces said the opposite: a filled, dimmed row reads as inactive.
      // 4px is the smallest width at which a double border renders as two
      // lines, which is why it is not 2px. Matches `statement-table.tsx`.
      'border-t-[1.5px] border-t-foreground font-semibold',
      '[&_tr]:border-b-0',
      '[&>tr:last-child>*]:border-b-4 [&>tr:last-child>*]:border-b-foreground',
      '[&>tr:last-child>*]:[border-bottom-style:double]',
      className,
    )}
    {...props}
  />
));
TableFooter.displayName = 'TableFooter';

const TableRow = React.forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement>>(
  ({ className, ...props }, ref) => (
    <tr
      ref={ref}
      className={cn(
        // T-03: row separators only. No vertical rules, no zebra striping —
        // zebra fights with the section shading financial statements need.
        'border-b transition-colors motion-reduce:transition-none',
        'hover:bg-muted/50 data-[state=selected]:bg-muted',
        className,
      )}
      {...props}
    />
  ),
);
TableRow.displayName = 'TableRow';

export interface TableHeadProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  /**
   * T-01/N-01/N-02: a money or quantity column. Right-aligned with tabular
   * figures — the header too, because a right-aligned column under a
   * left-aligned label is the alignment failure N-02 exists to prevent.
   */
  numeric?: boolean;
}

const TableHead = React.forwardRef<HTMLTableCellElement, TableHeadProps>(
  ({ className, numeric = false, scope = 'col', ...props }, ref) => (
    <th
      ref={ref}
      // A-06: a `<th>` without a scope is a `<td>` that happens to be bold.
      // Defaulted rather than required, and still overridable — a row header
      // inside `<tbody>` passes `scope="row"`.
      scope={scope}
      className={cn(
        // T-02: Caption role — `text-xs`, muted, 600 weight. `text-sm`/500
        // was Body size doing a caption's job, so headers and figures
        // competed for the same level of the hierarchy.
        'h-10 px-2 align-middle text-xs font-semibold text-muted-foreground',
        '[&:has([role=checkbox])]:pr-0',
        numeric ? 'text-right tabular-nums lining-nums' : 'text-left',
        className,
      )}
      {...props}
    />
  ),
);
TableHead.displayName = 'TableHead';

export interface TableCellProps extends React.TdHTMLAttributes<HTMLTableCellElement> {
  /**
   * N-01/N-02: every monetary figure is right-aligned with
   * `tabular-nums`. Non-tabular figures in a column of money is the single
   * most common typographic failure in accounting software — the digits
   * fail to line up and the eye cannot scan the column.
   */
  numeric?: boolean;
}

const TableCell = React.forwardRef<HTMLTableCellElement, TableCellProps>(
  ({ className, numeric = false, ...props }, ref) => (
    <td
      ref={ref}
      className={cn(
        'p-2 align-middle [&:has([role=checkbox])]:pr-0',
        // `lining-nums` alongside `tabular-nums`: a handful of system faces
        // default to OLD-STYLE figures, whose 3, 4, 7 and 9 drop below the
        // baseline. Tabular spacing keeps such a column the right WIDTH
        // while the digits themselves still fail to line up — the exact
        // failure N-01 exists to prevent, on the devices least likely to be
        // the ones anybody checks.
        numeric && 'text-right tabular-nums lining-nums',
        className,
      )}
      {...props}
    />
  ),
);
TableCell.displayName = 'TableCell';

/**
 * Kept as a standalone export for a caller that needs to build the caption
 * itself. Prefer `<Table caption=…>`: an affordance that has to be
 * remembered is one that gets forgotten, and this one was — by all
 * twenty-two files that compose these primitives.
 */
const TableCaption = React.forwardRef<
  HTMLTableCaptionElement,
  React.HTMLAttributes<HTMLTableCaptionElement>
>(({ className, ...props }, ref) => (
  <caption
    ref={ref}
    className={cn('mt-4 text-left text-sm text-muted-foreground', className)}
    {...props}
  />
));
TableCaption.displayName = 'TableCaption';

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption };

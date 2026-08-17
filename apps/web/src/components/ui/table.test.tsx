import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from './table';

/**
 * These primitives are composed by twenty-two files. Anything they get wrong
 * is wrong twenty-two times, which is why the Document 8 table rules are
 * asserted HERE — on the defaults — rather than being checked call site by
 * call site.
 */
describe('Table', () => {
  it('renders headers and row data', () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Client</TableHead>
            <TableHead>Due</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Acme Ltd</TableCell>
            <TableCell>৳ 70,000.00</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    expect(screen.getByText('Client')).toBeInTheDocument();
    expect(screen.getByText('Acme Ltd')).toBeInTheDocument();
    expect(screen.getByText('৳ 70,000.00')).toBeInTheDocument();
  });

  it('gives every column header a scope without being asked (A-06)', () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Client</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableHead scope="row">Acme Ltd</TableHead>
            <TableCell>৳ 70,000.00</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );

    // A `<th>` with no scope is a `<td>` that happens to be bold: a screen
    // reader cannot tell the user which column a figure belongs to, and
    // screen-reader users are among the people accounting software serves
    // worst. Defaulted, so forgetting it is no longer possible…
    expect(screen.getByRole('columnheader', { name: 'Client' })).toHaveAttribute('scope', 'col');
    // …and still overridable, because a row header inside <tbody> is real.
    expect(screen.getByRole('rowheader', { name: 'Acme Ltd' })).toHaveAttribute('scope', 'row');
  });

  it('names the table with a real caption and describes it with a summary (A-06)', () => {
    render(
      <Table
        caption="Money owed to us, by how late it is."
        summary="One row per customer. Figures are as at today and exclude draft invoices."
      >
        <TableBody>
          <TableRow>
            <TableCell>Acme Ltd</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );

    // The upstream `TableCaption` export existed for a year and was imported
    // by exactly zero of the twenty-two files that compose these primitives
    // — the usual fate of an accessibility affordance a caller has to
    // remember. As a prop, forgetting it is visible in the call site.
    const caption = screen.getByText('Money owed to us, by how late it is.');
    expect(caption.tagName).toBe('CAPTION');

    // The HTML `summary` attribute is obsolete and surfaced by nothing, so
    // the prose is real text wired up with `aria-describedby` instead.
    const table = screen.getByRole('table');
    const summary = screen.getByText(/exclude draft invoices/);
    expect(table.getAttribute('aria-describedby')).toBe(summary.id);
  });

  it('leaves the caption out entirely when there is none', () => {
    const { container } = render(
      <Table>
        <TableBody>
          <TableRow>
            <TableCell>Acme Ltd</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    // An empty <caption> would be announced as a nameless one. Nothing is
    // better than an empty something.
    expect(container.querySelector('caption')).toBeNull();
    expect(screen.getByRole('table')).not.toHaveAttribute('aria-describedby');
  });

  it('sizes column headers as a caption, not as body text (T-02)', () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Client</TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );
    // §4.1: table headers are the Caption role — text-xs, 600 weight,
    // muted. Inheriting the table's text-sm at weight 500 put headers and
    // figures on the same level of the hierarchy, so neither led.
    const head = screen.getByRole('columnheader', { name: 'Client' });
    expect(head.className).toContain('text-xs');
    expect(head.className).toContain('font-semibold');
    expect(head.className).toContain('text-muted-foreground');
  });

  it('right-aligns money with tabular figures on request (N-01/N-02)', () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead numeric>Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell numeric>৳ 21,15,465.00</TableCell>
            <TableCell>Acme Ltd</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );

    // N-01 is the single most common typographic failure in accounting
    // software: without tabular figures the digits do not line up and the
    // eye cannot scan a column of money at all.
    const cell = screen.getByText('৳ 21,15,465.00');
    expect(cell.className).toContain('text-right');
    expect(cell.className).toContain('tabular-nums');

    // N-02 covers the header too — a left-aligned label over a
    // right-aligned column is the misalignment the rule exists to stop.
    const head = screen.getByRole('columnheader', { name: 'Amount' });
    expect(head.className).toContain('text-right');
    expect(head.className).toContain('tabular-nums');

    // Text is untouched. `numeric` is opt-in rather than inferred because a
    // column of money and a column of invoice NUMBERS look identical to a
    // heuristic and want opposite treatments.
    expect(screen.getByText('Acme Ltd').className).not.toContain('text-right');
  });

  it('closes a footer with a double rule and no grey wash (T-04)', () => {
    render(
      <Table>
        <TableFooter data-testid="foot">
          <TableRow>
            <TableCell>Total</TableCell>
            <TableCell numeric>৳ 22,97,965.00</TableCell>
          </TableRow>
        </TableFooter>
      </Table>,
    );

    const foot = screen.getByTestId('foot');
    // The double underline is not decoration — it is the convention that
    // tells an accountant "this is final".
    expect(foot.className).toContain('[border-bottom-style:double]');
    expect(foot.className).toContain('border-t-[1.5px]');
    expect(foot.className).toContain('font-semibold');
    // The `bg-muted/50` this replaces said the opposite of "final": a
    // filled, dimmed row reads as inactive, and T-03 bans fills in tables
    // anyway because they fight the section shading statements need.
    expect(foot.className).not.toContain('bg-muted');
  });

  it('caps the scroll height when the header is sticky (T-08)', () => {
    const { container } = render(
      <Table stickyHeader>
        <TableHeader>
          <TableRow>
            <TableHead>Client</TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );

    // This is the half of T-08 that is easy to leave out and impossible to
    // notice: with no height cap the container never scrolls vertically, so
    // `sticky top-0` has nothing to stick to and silently does nothing. The
    // header looked pinned in the markup and was not pinned on screen.
    const scroller = container.firstElementChild!;
    expect(scroller.className).toContain('max-h-');
    expect(scroller.className).toContain('overflow-auto');

    const table = screen.getByRole('table');
    expect(table.className).toContain('[&_thead_th]:sticky');
    expect(table.className).toContain('[&_thead_th]:top-0');
    // An opaque fill is not optional: without it the scrolled rows show
    // through the pinned header.
    expect(table.className).toContain('[&_thead_th]:bg-background');
  });

  it('does not cap the height when the header is not sticky', () => {
    const { container } = render(
      <Table>
        <TableBody>
          <TableRow>
            <TableCell>Acme Ltd</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    expect(container.firstElementChild!.className).not.toContain('max-h-');
  });

  it('freezes the first column for a phone, and stacks the corner above both (R-01)', () => {
    render(
      <Table stickyHeader frozenFirstColumn>
        <TableHeader>
          <TableRow>
            <TableHead>Client</TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );

    // R-01: a financial table on a phone scrolls sideways with its first
    // column frozen. It is never truncated with an ellipsis and never
    // silently drops a column — a figure the reader cannot see is worse
    // than a figure they must scroll to.
    const table = screen.getByRole('table');
    expect(table.className).toContain('[&_tr>*:first-child]:sticky');
    expect(table.className).toContain('[&_tr>*:first-child]:left-0');
    // The corner cell is pinned on both axes, so it has to outrank both.
    expect(table.className).toContain('[&_thead_tr>*:first-child]:z-20');
  });

  it('still exports a standalone TableCaption', () => {
    render(
      <Table>
        <TableCaption>Assets we still own.</TableCaption>
        <TableBody>
          <TableRow>
            <TableCell>Delivery van</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    expect(screen.getByText('Assets we still own.').tagName).toBe('CAPTION');
  });
});

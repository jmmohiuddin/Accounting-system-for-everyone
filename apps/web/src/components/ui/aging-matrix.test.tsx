import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AgingMatrix, type AgingRow } from './aging-matrix';

const BUCKETS = [
  { id: 'current', label: 'Current' },
  { id: '1-30', label: '1–30 days' },
  { id: '31-60', label: '31–60 days' },
];

const ROWS: AgingRow[] = [
  {
    partyId: 'rafiq',
    partyName: 'Rafiq Electronics',
    cells: {
      current: { amount: '100000.00', count: 2 },
      '1-30': { amount: '0.00' },
      '31-60': { amount: '82500.00', count: 1 },
    },
    total: '182500.00',
  },
  {
    partyId: 'shathi',
    partyName: 'Shathi Traders',
    cells: { current: { amount: '2115465.00' }, '1-30': { amount: null } },
    total: '2115465.00',
  },
];

describe('AgingMatrix', () => {
  it('uses real table semantics with a caption and row/column headers (A-06)', () => {
    render(
      <AgingMatrix
        caption="Money owed to us, by how late it is."
        partyLabel="Customer"
        buckets={BUCKETS}
        rows={ROWS}
      />,
    );

    expect(screen.getByText('Money owed to us, by how late it is.').tagName).toBe('CAPTION');
    expect(screen.getByRole('columnheader', { name: 'Customer' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: '31–60 days' })).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: 'Rafiq Electronics' })).toBeInTheDocument();
  });

  it('formats every figure through format-money and never invents one (N-01…N-07)', () => {
    render(
      <AgingMatrix
        caption="Money owed to us."
        partyLabel="Customer"
        buckets={BUCKETS}
        rows={ROWS}
      />,
    );

    // Bangladeshi lakh grouping, from the shared formatter.
    expect(screen.getByText('৳ 1,00,000.00')).toBeInTheDocument();
    expect(screen.getAllByText('৳ 21,15,465.00').length).toBe(2); // the cell and the row total
    // N-07: a figure that cannot be computed says so — never 0, never a
    // dash. That covers the explicit `null` AND the 31–60 bucket Shathi
    // Traders simply has no key for. An absent figure is one nobody
    // asserted, and printing `৳ 0.00` there would tell the reader this
    // customer owes nothing in that bucket on no evidence at all — in an
    // aging report, the one place a fabricated zero stops somebody chasing
    // a real debt.
    expect(screen.getAllByText('not meaningful').length).toBe(2);
    // A zero that WAS asserted still renders as one. The distinction is the
    // whole rule: `{ amount: '0.00' }` is a claim, an absent key is silence.
    expect(screen.getAllByText('৳ 0.00').length).toBe(1);
  });

  it('makes every cell with something behind it drillable and keyboard-reachable (T-07)', async () => {
    const user = userEvent.setup();
    const onCellSelect = vi.fn();
    render(
      <AgingMatrix
        caption="Money owed to us."
        partyLabel="Customer"
        buckets={BUCKETS}
        rows={ROWS}
        onCellSelect={onCellSelect}
      />,
    );

    // A-02: the name says which party and which bucket, not just a figure.
    const cell = screen.getByRole('button', {
      name: 'Rafiq Electronics, 31–60 days, ৳ 82,500.00, 1 documents',
    });
    // A-05: underlined on focus as well as on hover.
    expect(cell.className).toContain('focus-visible:underline');

    cell.focus();
    await user.keyboard('{Enter}');
    expect(onCellSelect).toHaveBeenCalledWith({ partyId: 'rafiq', bucketId: '31-60' });
  });

  it('drills through a stated zero, and leaves "not meaningful" inert (T-07/N-07)', async () => {
    const user = userEvent.setup();
    const onCellSelect = vi.fn();
    render(
      <AgingMatrix
        caption="Money owed to us."
        partyLabel="Customer"
        buckets={BUCKETS}
        rows={ROWS}
        onCellSelect={onCellSelect}
      />,
    );

    // T-07 says EVERY figure cell is a drill-through target, and a stated
    // zero is a figure. It is also the figure a reader most wants to check:
    // "nothing in 1–30 days" is exactly the claim they came to verify when
    // they were expecting something there. Suppressing the drill made the
    // zero the one number in the table you had to take on faith.
    const zero = screen.getByRole('button', { name: /1–30 days, ৳ 0\.00/ });
    await user.click(zero);
    expect(onCellSelect).toHaveBeenCalledWith({ partyId: 'rafiq', bucketId: '1-30' });

    // "Not meaningful" stays plain text, and that is not an exception to
    // T-07: there is no figure, so there are no entries behind it. A button
    // there would promise a destination that does not exist.
    screen.getAllByText('not meaningful').forEach((cell) => {
      expect(cell.closest('button')).toBeNull();
    });
  });

  it('read-only keeps every figure at FULL contrast and simply removes the drill (§6.4)', async () => {
    const user = userEvent.setup();
    const onCellSelect = vi.fn();
    const { container } = render(
      <AgingMatrix
        caption="Money owed to us."
        partyLabel="Customer"
        buckets={BUCKETS}
        rows={ROWS}
        onCellSelect={onCellSelect}
        readOnly
      />,
    );

    expect(screen.queryAllByRole('button')).toHaveLength(0);
    // Nothing is dimmed — a dimmed figure is a figure the reader mistrusts.
    expect(container.querySelector('.opacity-50')).toBeNull();
    const figure = screen.getByText('৳ 82,500.00');
    expect(figure.className).toContain('text-foreground');

    await user.click(figure);
    expect(onCellSelect).not.toHaveBeenCalled();
    expect(screen.getByText(/Read-only/)).toBeInTheDocument();
  });

  it('disabled dims the whole matrix — a different signal from read-only', () => {
    const { container } = render(
      <AgingMatrix
        caption="Money owed to us."
        partyLabel="Customer"
        buckets={BUCKETS}
        rows={ROWS}
        onCellSelect={vi.fn()}
        disabled
      />,
    );

    expect(container.querySelector('.opacity-50')).not.toBeNull();
    expect(screen.queryByText(/Read-only/)).not.toBeInTheDocument();
  });

  it('closes the totals row with a double rule (T-04)', () => {
    render(
      <AgingMatrix
        caption="Money owed to us."
        partyLabel="Customer"
        buckets={BUCKETS}
        rows={ROWS}
        columnTotals={{ current: '2215465.00', '1-30': '0.00', '31-60': '82500.00' }}
        grandTotal="2297965.00"
      />,
    );

    const grand = screen.getByText('৳ 22,97,965.00');
    expect(grand.className).toContain('border-double');
    expect(grand.className).toContain('border-b-4');
  });

  it('renders a real empty state, never a bare "No data" (§11.3)', () => {
    render(
      <AgingMatrix caption="Money owed to us." partyLabel="Customer" buckets={BUCKETS} rows={[]} />,
    );
    expect(screen.getByText('Nothing outstanding')).toBeInTheDocument();
    expect(screen.getByText(/will appear here/)).toBeInTheDocument();
  });

  it('shows content-shaped skeletons while loading (§11.4)', () => {
    const { container } = render(
      <AgingMatrix
        caption="Money owed to us."
        partyLabel="Customer"
        buckets={BUCKETS}
        rows={ROWS}
        loading
      />,
    );
    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
  });
});

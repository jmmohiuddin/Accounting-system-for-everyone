import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ScheduleTable, type ScheduleRow } from './schedule-table';

const COLUMNS = [
  { id: 'charge', label: 'Charge for the year', type: 'money' as const },
  { id: 'accumulated', label: 'Accumulated', type: 'money' as const },
  { id: 'carrying', label: 'Carrying amount', type: 'money' as const },
];

const ROWS: ScheduleRow[] = [
  {
    id: 'y1',
    periodLabel: 'Year 1',
    status: 'posted',
    postedLabel: '31 March 2026',
    values: { charge: '120000.00', accumulated: '120000.00', carrying: '480000.00' },
  },
  {
    id: 'y2',
    periodLabel: 'Year 2',
    status: 'scheduled',
    values: { charge: '120000.00', accumulated: '240000.00', carrying: '360000.00' },
  },
];

describe('ScheduleTable', () => {
  it('distinguishes posted from scheduled by a WORD, not by colour alone (A-03/D6)', () => {
    render(
      <ScheduleTable
        caption="Depreciation on the delivery van."
        periodLabel="Period"
        columns={COLUMNS}
        rows={ROWS}
      />,
    );

    // The primary carrier: it survives a black-and-white printout.
    expect(screen.getByText('Posted')).toBeInTheDocument();
    expect(screen.getByText('Scheduled')).toBeInTheDocument();
    expect(screen.getByText('31 March 2026')).toBeInTheDocument();
  });

  it('backs the word up with a solid rule for fact and a dashed rule for projection', () => {
    render(
      <ScheduleTable
        caption="Depreciation on the delivery van."
        periodLabel="Period"
        columns={COLUMNS}
        rows={ROWS}
      />,
    );

    const posted = screen.getByText('Year 1').closest('tr');
    const scheduled = screen.getByText('Year 2').closest('tr');
    expect(posted?.className).toContain('border-solid');
    expect(scheduled?.className).toContain('border-dashed');
    expect(scheduled?.className).not.toContain('border-solid');
  });

  it('drills a posted row to its entry, by keyboard, and offers nothing on a scheduled one', async () => {
    const user = userEvent.setup();
    const onRowSelect = vi.fn();
    render(
      <ScheduleTable
        caption="Depreciation on the delivery van."
        periodLabel="Period"
        columns={COLUMNS}
        rows={ROWS}
        onRowSelect={onRowSelect}
      />,
    );

    await user.tab(); // the scroll region
    await user.tab();
    const trigger = screen.getByRole('button', {
      name: 'Year 1, posted 31 March 2026 — open the entry',
    });
    expect(trigger).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onRowSelect).toHaveBeenCalledWith({ id: 'y1' });

    // A scheduled period has no entry to open. It is read-only text, not a
    // dimmed button promising a destination that does not exist.
    expect(screen.getByText('Year 2').closest('button')).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('formats money through the shared formatter and states progress plainly', () => {
    render(
      <ScheduleTable
        caption="Depreciation on the delivery van."
        periodLabel="Period"
        columns={COLUMNS}
        rows={ROWS}
      />,
    );

    expect(screen.getAllByText('৳ 1,20,000.00').length).toBe(3);
    expect(screen.getByText('৳ 4,80,000.00')).toBeInTheDocument();
    // §10: printed, never counted up.
    expect(screen.getByText('1 of 2 periods posted')).toBeInTheDocument();
  });

  it('renders a figure that cannot be computed as "not meaningful" (N-07)', () => {
    render(
      <ScheduleTable
        caption="Loan repayment."
        periodLabel="Instalment"
        columns={COLUMNS}
        rows={[{ ...ROWS[1]!, values: { charge: null, accumulated: '0.00', carrying: '0.00' } }]}
      />,
    );
    expect(screen.getByText('not meaningful')).toBeInTheDocument();
  });

  it('treats an ABSENT money figure as uncomputed too, never as a zero (N-07)', () => {
    render(
      <ScheduleTable
        caption="Loan repayment."
        periodLabel="Instalment"
        columns={COLUMNS}
        rows={[{ ...ROWS[1]!, values: { accumulated: '240000.00' } }]}
      />,
    );

    // The bug this pins down was the subtle half of N-07: `null` reached
    // "not meaningful", but a MISSING key fell through to `৳ 0.00`. So a
    // period whose depreciation the backend could not compute — the field
    // simply absent from the payload — rendered as a confident zero, and a
    // founder would have closed the month on a figure the system never
    // actually had. Two columns are absent here, and both say so.
    expect(screen.getAllByText('not meaningful').length).toBe(2);
    expect(screen.queryByText('৳ 0.00')).not.toBeInTheDocument();
    // A stated figure is unaffected: only the caller knows whether a period
    // is genuinely zero, so a genuine zero has to be SAID.
    expect(screen.getByText('৳ 2,40,000.00')).toBeInTheDocument();
  });

  it('read-only keeps every figure legible and removes only the drill (§6.4)', async () => {
    const user = userEvent.setup();
    const onRowSelect = vi.fn();
    const { container } = render(
      <ScheduleTable
        caption="Depreciation on the delivery van."
        periodLabel="Period"
        columns={COLUMNS}
        rows={ROWS}
        onRowSelect={onRowSelect}
        readOnly
      />,
    );

    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(container.querySelector('.opacity-50')).toBeNull();
    expect(screen.getByText('৳ 4,80,000.00')).toBeInTheDocument();
    expect(screen.getByText('Posted')).toBeInTheDocument();

    await user.click(screen.getByText('Year 1'));
    expect(onRowSelect).not.toHaveBeenCalled();
    expect(screen.getByText(/Read-only/)).toBeInTheDocument();
  });

  it('disabled dims the table instead — "not right now", not "not yours"', () => {
    const { container } = render(
      <ScheduleTable
        caption="Depreciation on the delivery van."
        periodLabel="Period"
        columns={COLUMNS}
        rows={ROWS}
        onRowSelect={vi.fn()}
        disabled
      />,
    );
    expect(container.querySelector('.opacity-50')).not.toBeNull();
    expect(screen.queryByText(/Read-only/)).not.toBeInTheDocument();
  });

  it('closes the totals row with a double rule (T-04)', () => {
    render(
      <ScheduleTable
        caption="Depreciation on the delivery van."
        periodLabel="Period"
        columns={COLUMNS}
        rows={ROWS}
        totals={{ charge: '240000.00', accumulated: '240000.00', carrying: '360000.00' }}
      />,
    );
    const footer = screen.getByRole('rowheader', { name: 'Total' }).closest('tr')!;
    const grand = [...footer.querySelectorAll('td')].filter((cell) =>
      cell.textContent?.includes('৳'),
    );
    expect(grand.length).toBeGreaterThan(0);
    grand.forEach((cell) => expect(cell.className).toContain('border-double'));
  });

  it('renders a real empty state, never a bare "No data" (§11.3)', () => {
    render(
      <ScheduleTable caption="Depreciation." periodLabel="Period" columns={COLUMNS} rows={[]} />,
    );
    expect(screen.getByText('No schedule yet')).toBeInTheDocument();
    expect(screen.getByText(/will appear here/)).toBeInTheDocument();
  });
});

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FilterChips } from './filter-chips';

const CHIPS = [
  { value: 'all', label: 'All' },
  { value: 'overdue', label: 'Overdue', count: 4 },
  { value: 'low-stock', label: 'Low stock', count: 2 },
];

describe('FilterChips', () => {
  it('is a group of independent toggles — pressed, NOT a radiogroup', () => {
    render(
      <FilterChips label="Filter invoices" chips={CHIPS} value={['all']} onValueChange={vi.fn()} />,
    );

    expect(screen.getByRole('group', { name: 'Filter invoices' })).toBeInTheDocument();
    // The distinction from SegmentedControl: several of these can be on.
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);

    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Overdue, 4' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('is fully operable from the keyboard — each chip its own tab stop', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <FilterChips
        label="Filter invoices"
        chips={CHIPS}
        value={['all']}
        onValueChange={onValueChange}
        exclusiveValue="all"
      />,
    );

    await user.tab();
    expect(screen.getByRole('button', { name: 'All' })).toHaveFocus();

    await user.tab();
    expect(screen.getByRole('button', { name: 'Overdue, 4' })).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(onValueChange).toHaveBeenLastCalledWith(['overdue']);

    await user.tab();
    await user.keyboard(' ');
    expect(onValueChange).toHaveBeenLastCalledWith(['low-stock']);
  });

  it('keeps several filters on at once, and the "All" chip exclusive in both directions', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const { rerender } = render(
      <FilterChips
        label="Filter invoices"
        chips={CHIPS}
        value={['overdue']}
        onValueChange={onValueChange}
        exclusiveValue="all"
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Low stock, 2' }));
    expect(onValueChange).toHaveBeenLastCalledWith(['overdue', 'low-stock']);

    rerender(
      <FilterChips
        label="Filter invoices"
        chips={CHIPS}
        value={['overdue', 'low-stock']}
        onValueChange={onValueChange}
        exclusiveValue="all"
      />,
    );
    await user.click(screen.getByRole('button', { name: 'All' }));
    expect(onValueChange).toHaveBeenLastCalledWith(['all']);
  });

  it('never leaves the bar claiming no filter while the list shows everything', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <FilterChips
        label="Filter invoices"
        chips={CHIPS}
        value={['overdue']}
        onValueChange={onValueChange}
        exclusiveValue="all"
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Overdue, 4' }));
    expect(onValueChange).toHaveBeenLastCalledWith(['all']);
  });

  it('read-only renders the query as content, not as greyed controls (§6.4)', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const { container } = render(
      <FilterChips
        label="Filter invoices"
        chips={CHIPS}
        value={['overdue']}
        onValueChange={onValueChange}
        readOnly
      />,
    );

    const group = screen.getByRole('group', { name: 'Filter invoices' });
    expect(group).toHaveAttribute('aria-readonly', 'true');
    expect(group).not.toHaveAttribute('aria-disabled');

    // Not a dimmed button — not a button at all.
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(container.querySelector('.opacity-50')).toBeNull();

    // Still fully legible, and the applied state is carried by a word as
    // well as by the fill (A-03/D6).
    expect(screen.getByText('Overdue')).toBeInTheDocument();
    expect(screen.getByText('— applied')).toBeInTheDocument();

    await user.click(screen.getByText('All'));
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('disabled dims the controls and keeps them as controls — "not right now"', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <FilterChips
        label="Filter invoices"
        chips={CHIPS}
        value={['all']}
        onValueChange={onValueChange}
        disabled
      />,
    );

    const group = screen.getByRole('group', { name: 'Filter invoices' });
    expect(group).toHaveAttribute('aria-disabled', 'true');
    expect(group).not.toHaveAttribute('aria-readonly');
    // The visible difference from read-only.
    expect(group.className).toContain('opacity-50');

    screen.getAllByRole('button').forEach((chip) => expect(chip).toBeDisabled());
    await user.click(screen.getByRole('button', { name: 'Overdue, 4' }));
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('renders the reason a single chip is unavailable, rather than hiding it', () => {
    render(
      <FilterChips
        label="Filter invoices"
        chips={[
          CHIPS[0]!,
          { ...CHIPS[1]!, disabled: true, disabledReason: 'no due dates recorded yet' },
        ]}
        value={['all']}
        onValueChange={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Overdue, 4' })).toBeDisabled();
    expect(screen.getByText(/no due dates recorded yet/)).toBeInTheDocument();
  });

  it('renders a real empty state, never a bare "No data" (§11.3)', () => {
    render(<FilterChips label="Filter invoices" chips={[]} value={[]} onValueChange={vi.fn()} />);
    expect(screen.getByText('No filters for this list yet')).toBeInTheDocument();
    expect(screen.getByText(/narrow this list down/)).toBeInTheDocument();
  });
});

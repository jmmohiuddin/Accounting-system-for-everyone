import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SegmentedControl } from './segmented-control';

const BASIS = [
  { value: 'accrual', label: 'Accrual' },
  { value: 'cash', label: 'Cash' },
];

const PERIOD = [
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
  { value: 'year', label: 'Year' },
];

describe('SegmentedControl', () => {
  it('exposes radiogroup semantics — NOT a row of toggle buttons (§6.3)', () => {
    render(
      <SegmentedControl label="Basis" options={BASIS} value="accrual" onValueChange={vi.fn()} />,
    );

    // The group announces itself as one exclusive question...
    const group = screen.getByRole('radiogroup', { name: 'Basis' });
    expect(group).toBeInTheDocument();

    // ...with one answer each, and exactly one selected.
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(radios[0]).toHaveAttribute('aria-checked', 'true');
    expect(radios[1]).toHaveAttribute('aria-checked', 'false');

    // The failure this test exists to catch: a row of toggle buttons.
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    radios.forEach((radio) => expect(radio).not.toHaveAttribute('aria-pressed'));
  });

  it('is one tab stop, and the arrow keys move and select (WAI-ARIA radiogroup)', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <SegmentedControl
        label="Period"
        options={PERIOD}
        value="month"
        onValueChange={onValueChange}
      />,
    );

    const [month, quarter, year] = screen.getAllByRole('radio');
    expect(month).toHaveAttribute('tabindex', '0');
    expect(quarter).toHaveAttribute('tabindex', '-1');
    expect(year).toHaveAttribute('tabindex', '-1');

    await user.tab();
    expect(month).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(onValueChange).toHaveBeenLastCalledWith('quarter');
    expect(quarter).toHaveFocus();

    await user.keyboard('{End}');
    expect(onValueChange).toHaveBeenLastCalledWith('year');

    await user.keyboard('{Home}');
    expect(onValueChange).toHaveBeenLastCalledWith('month');
  });

  it('wraps at the ends and skips a disabled option rather than landing on it', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <SegmentedControl
        label="Period"
        options={[PERIOD[0]!, { ...PERIOD[1]!, disabled: true }, PERIOD[2]!]}
        value="month"
        onValueChange={onValueChange}
      />,
    );

    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(onValueChange).toHaveBeenLastCalledWith('year');

    await user.keyboard('{ArrowRight}');
    expect(onValueChange).toHaveBeenLastCalledWith('month');
  });

  it('read-only is NOT disabled — full contrast, still announced, but unchangeable', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <SegmentedControl
        label="Basis"
        options={BASIS}
        value="cash"
        onValueChange={onValueChange}
        readOnly
      />,
    );

    const group = screen.getByRole('radiogroup', { name: 'Basis' });
    expect(group).toHaveAttribute('aria-readonly', 'true');
    // The distinction: read-only never claims to be disabled...
    expect(group).not.toHaveAttribute('aria-disabled');
    // ...and is never dimmed. A Viewer reads this at the same contrast an
    // Editor does.
    expect(group.className).not.toContain('opacity-50');

    const [accrual, cash] = screen.getAllByRole('radio');
    // The answer stays reachable so a keyboard user can read it.
    expect(cash).toHaveAttribute('tabindex', '0');
    expect(cash).not.toBeDisabled();

    await user.click(accrual!);
    expect(onValueChange).not.toHaveBeenCalled();

    await user.tab();
    expect(cash).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(onValueChange).not.toHaveBeenCalled();

    expect(screen.getByText(/Read-only/)).toBeInTheDocument();
  });

  it('disabled IS dimmed, out of the tab order, and says "not right now"', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <SegmentedControl
        label="Basis"
        options={BASIS}
        value="accrual"
        onValueChange={onValueChange}
        disabled
      />,
    );

    const group = screen.getByRole('radiogroup', { name: 'Basis' });
    expect(group).toHaveAttribute('aria-disabled', 'true');
    expect(group).not.toHaveAttribute('aria-readonly');
    // The dimming is the "not right now" signal, and read-only never has it.
    expect(group.className).toContain('opacity-50');

    screen.getAllByRole('radio').forEach((radio) => expect(radio).toBeDisabled());

    await user.click(screen.getAllByRole('radio')[1]!);
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('renders a real empty state, never a bare "No data" (§11.3)', () => {
    render(<SegmentedControl label="Basis" options={[]} value={null} onValueChange={vi.fn()} />);
    expect(screen.getByText('No views to switch between yet')).toBeInTheDocument();
    expect(screen.getByText(/will appear here/)).toBeInTheDocument();
    expect(screen.queryByText(/^No data$/)).not.toBeInTheDocument();
  });

  it('associates its error message with the group and announces it (§11.2/A-11)', () => {
    render(
      <SegmentedControl
        label="Basis"
        options={BASIS}
        value="accrual"
        onValueChange={vi.fn()}
        error="We couldn't switch basis because the period isn't closed yet."
      />,
    );

    const group = screen.getByRole('radiogroup', { name: 'Basis' });
    const alert = screen.getByRole('alert');
    expect(group).toHaveAttribute('aria-invalid', 'true');
    expect(group.getAttribute('aria-describedby')).toBe(alert.id);
    // A-03/D6: the icon never carries the meaning — there is always a word.
    expect(alert).toHaveTextContent("Couldn't do that");
  });
});

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CommandPalette, type CommandPaletteItem } from './command-palette';

const ITEMS: CommandPaletteItem[] = [
  { id: 'dash', label: 'Dashboard', group: 'Go to' },
  { id: 'rafiq', label: 'Rafiq Electronics', hint: 'Customer · Dhaka', group: 'Go to' },
  { id: 'expense', label: 'Record an office expense', group: 'Record', keywords: ['spend'] },
  {
    id: 'close',
    label: 'Close the period',
    group: 'Record',
    disabled: true,
    disabledReason: 'August still has unreconciled lines',
  },
];

describe('CommandPalette', () => {
  it('is a combobox owning a listbox, with the highlight on aria-activedescendant', () => {
    render(<CommandPalette open onOpenChange={vi.fn()} items={ITEMS} onSelect={vi.fn()} />);

    const input = screen.getByRole('combobox', { name: 'Search' });
    const list = screen.getByRole('listbox', { name: 'Results' });
    expect(input).toHaveAttribute('aria-controls', list.id);
    expect(input).toHaveAttribute('aria-activedescendant', expect.stringContaining('dash'));
    expect(screen.getAllByRole('option')).toHaveLength(4);
  });

  it('moves with the arrows, jumps with Home/End, and opens with Enter', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<CommandPalette open onOpenChange={vi.fn()} items={ITEMS} onSelect={onSelect} />);

    const input = screen.getByRole('combobox', { name: 'Search' });
    expect(input).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(input).toHaveAttribute('aria-activedescendant', expect.stringContaining('rafiq'));

    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'rafiq' }));

    // End lands on the last SELECTABLE option, skipping the disabled one.
    await user.keyboard('{End}');
    expect(input).toHaveAttribute('aria-activedescendant', expect.stringContaining('expense'));

    await user.keyboard('{Home}');
    expect(input).toHaveAttribute('aria-activedescendant', expect.stringContaining('dash'));
  });

  it('never lands on a disabled option, and says why it is unavailable', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<CommandPalette open onOpenChange={vi.fn()} items={ITEMS} onSelect={onSelect} />);

    const closeOption = screen.getByRole('option', { name: /Close the period/ });
    expect(closeOption).toHaveAttribute('aria-disabled', 'true');
    // A-05: the reason is on screen, not in a tooltip.
    expect(closeOption).toHaveTextContent('August still has unreconciled lines');

    const input = screen.getByRole('combobox', { name: 'Search' });
    await user.keyboard('{ArrowUp}');
    expect(input).toHaveAttribute('aria-activedescendant', expect.stringContaining('expense'));

    await user.click(closeOption);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('filters on the label, the hint and the hidden keywords', async () => {
    const user = userEvent.setup();
    render(<CommandPalette open onOpenChange={vi.fn()} items={ITEMS} onSelect={vi.fn()} />);

    await user.type(screen.getByRole('combobox', { name: 'Search' }), 'spend');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option', { name: /office expense/ })).toBeInTheDocument();
  });

  it('leaves a controlled query alone — a server search is not re-filtered locally', async () => {
    const user = userEvent.setup();
    const onQueryChange = vi.fn();
    render(
      <CommandPalette
        open
        onOpenChange={vi.fn()}
        items={ITEMS}
        onSelect={vi.fn()}
        query="zzz"
        onQueryChange={onQueryChange}
      />,
    );

    // The caller has already filtered; filtering again would hide matches
    // the server found.
    expect(screen.getAllByRole('option')).toHaveLength(4);
    await user.type(screen.getByRole('combobox', { name: 'Search' }), 'a');
    expect(onQueryChange).toHaveBeenCalledWith('zzza');
  });

  it('opens and closes on ⌘K / Ctrl-K', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <CommandPalette open={false} onOpenChange={onOpenChange} items={ITEMS} onSelect={vi.fn()} />,
    );

    await user.keyboard('{Meta>}k{/Meta}');
    expect(onOpenChange).toHaveBeenLastCalledWith(true);

    await user.keyboard('{Control>}k{/Control}');
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
  });

  it('closes on Escape (Radix Dialog, not a hand-rolled overlay)', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(<CommandPalette open onOpenChange={onOpenChange} items={ITEMS} onSelect={vi.fn()} />);

    await user.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('renders a real empty state when nothing matches (§11.3)', async () => {
    const user = userEvent.setup();
    render(<CommandPalette open onOpenChange={vi.fn()} items={ITEMS} onSelect={vi.fn()} />);

    await user.type(screen.getByRole('combobox', { name: 'Search' }), 'qqqqq');
    expect(screen.getByText('Nothing matches that')).toBeInTheDocument();
    expect(screen.getByText(/turn up here/)).toBeInTheDocument();
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });

  it('announces a search failure in plain language, never as a toast (§11.2)', () => {
    render(
      <CommandPalette
        open
        onOpenChange={vi.fn()}
        items={[]}
        onSelect={vi.fn()}
        error="Search is unavailable for a moment. Everything else still works."
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent("Couldn't do that");
    expect(alert).toHaveTextContent('Everything else still works');
    expect(screen.getByRole('combobox', { name: 'Search' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  it('accepts `disabled` — "not right now" is a real state for an overlay (§6.4)', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <CommandPalette
        open={true}
        onOpenChange={vi.fn()}
        items={ITEMS}
        onSelect={onSelect}
        disabled
      />,
    );

    // `disabled` was previously omitted alongside `readOnly`, which was an
    // over-reading of §6.4: the exemption it grants navigation components
    // covers read-only, and nothing else. "Not right now" is a real and
    // different fact about a search overlay — the books are mid-restore,
    // the session is re-authenticating — and a caller with no way to say it
    // ends up building a second overlay to say it instead.
    const input = screen.getByRole('combobox', { name: 'Search' });
    expect(input).toBeDisabled();

    await user.click(screen.getByRole('option', { name: /Dashboard/ }));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('does not claim ⌘K while disabled', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <CommandPalette
        open={false}
        onOpenChange={onOpenChange}
        items={ITEMS}
        onSelect={vi.fn()}
        disabled
      />,
    );
    // A keystroke that opens an overlay which then refuses everything is
    // worse than a keystroke that does nothing.
    await user.keyboard('{Meta>}k{/Meta}');
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('has no read-only mode — what a Viewer may reach is the caller’s result set (§6.4)', () => {
    // Deliberate omission, documented in the design system: `readOnly` is
    // not part of CommandPaletteProps. A palette listing actions a Viewer
    // cannot take and then refusing them is the exact "feels broken rather
    // than scoped" failure §6.4 warns about.
    const props = { open: true, onOpenChange: vi.fn(), items: ITEMS, onSelect: vi.fn() };
    expect(Object.keys(props)).not.toContain('readOnly');
    render(<CommandPalette {...props} />);
    expect(screen.getByRole('listbox', { name: 'Results' })).not.toHaveAttribute('aria-readonly');
  });
});

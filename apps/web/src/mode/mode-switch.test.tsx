import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { ModeProvider } from './mode-context.js';
import { installLocalStorageStub } from './test-local-storage.js';
import { ModeSwitch } from './mode-switch.js';

beforeEach(() => {
  installLocalStorageStub();
});

function renderSwitch() {
  return render(
    <ModeProvider userId="owner-1">
      <ModeSwitch />
    </ModeProvider>,
  );
}

describe('ModeSwitch', () => {
  it('is a radiogroup with exactly two options — §6.3: two states, no third', () => {
    renderSwitch();
    const group = screen.getByRole('radiogroup', { name: 'View mode' });
    expect(group).toBeInTheDocument();
    const options = screen.getAllByRole('radio');
    expect(options).toHaveLength(2);
    expect(options.map((o) => o.textContent)).toEqual(['Simple', 'Accounting']);
  });

  it('marks exactly one option checked, and moves the mark on selection', async () => {
    const user = userEvent.setup();
    renderSwitch();

    expect(screen.getByRole('radio', { name: 'Simple' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Accounting' })).not.toBeChecked();

    await user.click(screen.getByRole('radio', { name: 'Accounting' }));

    expect(screen.getByRole('radio', { name: 'Accounting' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Simple' })).not.toBeChecked();
  });

  it('A-01: is fully operable from the keyboard — one tab stop, arrows within', async () => {
    const user = userEvent.setup();
    renderSwitch();

    await user.tab();
    expect(screen.getByRole('radio', { name: 'Simple' })).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Accounting' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Accounting' })).toHaveFocus();

    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('radio', { name: 'Simple' })).toBeChecked();

    await user.keyboard('{End}');
    expect(screen.getByRole('radio', { name: 'Accounting' })).toBeChecked();

    await user.keyboard('{Home}');
    expect(screen.getByRole('radio', { name: 'Simple' })).toBeChecked();
  });

  it('A-04: both targets meet the 44px minimum and have real accessible names', () => {
    renderSwitch();
    for (const option of screen.getAllByRole('radio')) {
      expect(option.className).toContain('min-h-[44px]');
      expect(option.className).toContain('min-w-[44px]');
      expect(option).toHaveAccessibleName();
    }
  });

  it('A-05: selection needs no hover — a click and a keypress are both sufficient', async () => {
    const user = userEvent.setup();
    renderSwitch();
    // No pointerover/mouseenter is dispatched by keyboard interaction, so a
    // switch that only committed on hover would fail this outright.
    await user.tab();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: 'Accounting' })).toBeChecked();
  });
});

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Popover } from './popover.js';

/**
 * The rule this suite exists to defend is **A-05: no hover-only
 * interaction**. A CSS hover tooltip passes a desktop demo and fails every
 * phone and every keyboard, which is why Document 8 §6.3 specifies a popover
 * and not a tooltip. So the first two tests below open the panel with no
 * hover involved at all — once by tap, once by keyboard — and one test
 * asserts that hover is not even wired by default.
 */

function renderPopover(props: Partial<React.ComponentProps<typeof Popover>> = {}) {
  return render(
    <div>
      <Popover trigger="Money owed to you" label="What Money owed to you means" {...props}>
        <p>Work you have delivered and billed, where the payment has not arrived yet.</p>
      </Popover>
      <button type="button">Somewhere else</button>
    </div>,
  );
}

describe('Popover', () => {
  it('opens on tap — no hover anywhere in the interaction (A-05)', async () => {
    const user = userEvent.setup();
    renderPopover();

    const trigger = screen.getByRole('button', { name: 'Money owed to you' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('dialog', { name: 'What Money owed to you means' })).toBeVisible();
  });

  it('opens from the keyboard — Tab to it, Enter to open (A-01, A-05)', async () => {
    const user = userEvent.setup();
    renderPopover();

    await user.tab();
    const trigger = screen.getByRole('button', { name: 'Money owed to you' });
    expect(trigger).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toBeVisible();
  });

  it('opens from the keyboard with Space as well', async () => {
    const user = userEvent.setup();
    renderPopover();

    const trigger = screen.getByRole('button', { name: 'Money owed to you' });
    trigger.focus();
    await user.keyboard(' ');

    expect(screen.getByRole('dialog')).toBeVisible();
  });

  it('does not depend on hover: hovering does nothing unless hover is opted in', async () => {
    const user = userEvent.setup();
    renderPopover();

    await user.hover(screen.getByRole('button', { name: 'Money owed to you' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('adds hover as an extra way in when asked, without removing tap', async () => {
    const user = userEvent.setup();
    renderPopover({ openOnHover: true });

    const trigger = screen.getByRole('button', { name: 'Money owed to you' });
    await user.hover(trigger);
    expect(screen.getByRole('dialog')).toBeVisible();

    await user.unhover(trigger);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(trigger);
    expect(screen.getByRole('dialog')).toBeVisible();
  });

  it('still opens on a tap when hover is on — a tap focuses first, and that must not cancel it', async () => {
    const user = userEvent.setup();
    renderPopover({ openOnHover: true });

    // `pointer` rather than `click`: this is the phone's event sequence,
    // where focus lands before the click and there is no hover at all.
    const trigger = screen.getByRole('button', { name: 'Money owed to you' });
    await user.pointer([
      { keys: '[TouchA>]', target: trigger },
      { keys: '[/TouchA]', target: trigger },
    ]);

    expect(screen.getByRole('dialog')).toBeVisible();
  });

  it('closes on Escape and hands focus back to the trigger', async () => {
    const user = userEvent.setup();
    renderPopover();

    const trigger = screen.getByRole('button', { name: 'Money owed to you' });
    await user.click(trigger);
    expect(screen.getByRole('dialog')).toBeVisible();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('dismisses on a tap outside', async () => {
    const user = userEvent.setup();
    renderPopover();

    await user.click(screen.getByRole('button', { name: 'Money owed to you' }));
    expect(screen.getByRole('dialog')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Somewhere else' }));

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes again when the trigger is tapped a second time', async () => {
    const user = userEvent.setup();
    renderPopover();

    const trigger = screen.getByRole('button', { name: 'Money owed to you' });
    await user.click(trigger);
    await user.click(trigger);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('offers an explicit close control, which touch users need', async () => {
    const user = userEvent.setup();
    renderPopover({ showCloseButton: true });

    const trigger = screen.getByRole('button', { name: 'Money owed to you' });
    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: 'Close' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('names the panel and wires the trigger to it (A-02)', async () => {
    const user = userEvent.setup();
    renderPopover();

    const trigger = screen.getByRole('button', { name: 'Money owed to you' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');

    await user.click(trigger);
    const panel = screen.getByRole('dialog', { name: 'What Money owed to you means' });
    expect(trigger).toHaveAttribute('aria-controls', panel.id);
  });

  it('cannot be opened when disabled', async () => {
    const user = userEvent.setup();
    renderPopover({ disabled: true });

    const trigger = screen.getByRole('button', { name: 'Money owed to you' });
    expect(trigger).toBeDisabled();

    await user.click(trigger);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('reports its open state to a controlling parent', async () => {
    const user = userEvent.setup();
    const seen: boolean[] = [];
    render(
      <Popover
        trigger="Stock"
        label="What Stock means"
        open={false}
        onOpenChange={(next) => seen.push(next)}
      >
        <p>Goods you hold, waiting to be sold.</p>
      </Popover>,
    );

    await user.click(screen.getByRole('button', { name: 'Stock' }));

    expect(seen).toEqual([true]);
    // Controlled and told to stay shut, so it stayed shut.
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

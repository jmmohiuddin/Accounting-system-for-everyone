import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './confirm-dialog';

describe('ConfirmDialog', () => {
  it('calls onConfirm when the confirm button is clicked, and onOpenChange when cancelled', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();

    render(
      <ConfirmDialog
        open={true}
        onOpenChange={onOpenChange}
        title="Lock this period?"
        description="Both founders must confirm before a period can be locked."
        confirmLabel="Lock Period"
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByText('Lock this period?')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Lock Period' }));
    expect(onConfirm).toHaveBeenCalledOnce();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('disables both buttons while loading, and keeps saying what it is doing', () => {
    render(
      <ConfirmDialog
        open={true}
        onOpenChange={vi.fn()}
        title="Restore from backup?"
        description="This is the most sensitive operation in the system."
        confirmLabel="Restore"
        onConfirm={vi.fn()}
        loading
      />,
    );
    // The busy state now comes from Button's own `loading` prop rather than
    // a hand-rolled label swap, and the difference is deliberate: the label
    // SURVIVES. A button that turns into a generic "Working…" mid-action
    // stops telling the user which of two sensitive operations they just
    // triggered, at the one moment that matters most.
    const confirm = screen.getByRole('button', { name: 'Working… Restore' });
    expect(confirm).toBeDisabled();
    expect(confirm).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });

  it('renders a failure in the dialog, never as a toast (§11.2/F-04)', () => {
    render(
      <ConfirmDialog
        open={true}
        onOpenChange={vi.fn()}
        title="Lock this period?"
        description="Both founders must confirm before a period can be locked."
        onConfirm={vi.fn()}
        error="This period has an unbalanced entry in it. Fix the entry, then lock."
      />,
    );

    // A toast is a message the user cannot re-read, fired at the instant
    // they most need to read it. The failure stays in the dialog, so the
    // user can act on what it says while looking at it.
    expect(screen.getByRole('alert')).toHaveTextContent(/unbalanced entry/);
    // D6/A-03: the message leads with a word, not with a red icon alone.
    expect(screen.getByRole('alert')).toHaveTextContent(/Couldn't do that/);
    // The dialog stays open, and the action stays available to retry.
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
  });

  it('read-only removes the confirm action rather than dimming it (§6.4)', () => {
    render(
      <ConfirmDialog
        open={true}
        onOpenChange={vi.fn()}
        title="Lock this period?"
        description="Both founders must confirm before a period can be locked."
        confirmLabel="Lock Period"
        onConfirm={vi.fn()}
        readOnly
      />,
    );

    // A dimmed "Lock Period" reads as "you nearly can", which for a Viewer
    // is a promise the product will never keep. Read-only is not disabled:
    // the description stays at full contrast and the action is simply not
    // offered.
    expect(screen.queryByRole('button', { name: 'Lock Period' })).not.toBeInTheDocument();
    expect(screen.getByText(/Read-only/)).toBeInTheDocument();
    // "Cancel" implies they were part-way through doing something, and a
    // Viewer never was. (Two controls answer to "Close" here — the footer
    // button and the dialog's own cross; the footer one carries no icon.)
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    const closers = screen.getAllByRole('button', { name: 'Close' });
    expect(closers.some((button) => button.querySelector('svg') === null)).toBe(true);
  });
});

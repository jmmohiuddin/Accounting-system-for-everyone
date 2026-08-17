import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Input } from './input';
import { Label } from './label';

describe('Input + Label', () => {
  it('associates a label with its input and accepts typed text', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Label htmlFor="amount">Amount</Label>
        <Input id="amount" placeholder="0.00" />
      </>,
    );
    const input = screen.getByLabelText('Amount');
    await user.type(input, '5000');
    expect(input).toHaveValue('5000');
  });
});

describe('Input — the §6.4 state contract', () => {
  it('renders an error inline and ties it to the field, never as a toast (F-04/A-11)', () => {
    render(
      <>
        <Label htmlFor="amount">Amount</Label>
        <Input
          id="amount"
          error="That is more than this account holds. Pay from the bank instead."
        />
      </>,
    );

    const input = screen.getByLabelText('Amount');
    // F-04: a toast is a message the user cannot re-read, and a field error
    // is precisely the message they need to re-read while they fix it.
    const message = screen.getByRole('alert');
    expect(message).toHaveTextContent(/more than this account holds/);
    // A-11: associated programmatically, not merely placed nearby — a
    // screen-reader user who tabs into the field must hear why it failed.
    expect(input.getAttribute('aria-describedby')).toContain(message.id);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    // D6: the red edge is the second carrier of the meaning, never the only
    // one. The words are the first.
    expect(input.className).toContain('border-destructive');
  });

  it('renders a bare input when there is no error, so no existing layout moves', () => {
    const { container } = render(<Input aria-label="Amount" />);
    // Backwards compatibility is load-bearing here: twenty-odd forms
    // compose this and none of them pass `error` yet.
    expect(container.firstElementChild?.tagName).toBe('INPUT');
    expect(screen.getByLabelText('Amount')).not.toHaveAttribute('aria-invalid');
  });

  it('renders read-only as content at full contrast, never as a dimmed control (§6.4)', () => {
    render(<Input aria-label="Amount" readOnly value="52,000" onChange={() => {}} />);
    const input = screen.getByLabelText('Amount');

    // A Viewer sees read-only content: legible, FULL contrast, no
    // interaction affordance. A disabled control is dimmed and says "not
    // right now". Confusing them makes a Viewer feel broken rather than
    // scoped — so nothing here is dimmed and the field's edge drops away
    // instead.
    expect(input.className.split(' ')).not.toContain('opacity-50');
    expect(input.className).toContain('border-transparent');
    expect(input).toHaveAttribute('aria-readonly', 'true');
    expect(input).not.toBeDisabled();
  });

  it('keeps the value at full contrast while loading, and says it is busy', () => {
    render(<Input aria-label="Amount" loading value="52,000" onChange={() => {}} />);
    const input = screen.getByLabelText('Amount');
    // Busy is not broken: what the user typed is still true while it is
    // being saved, so it is not dimmed — and unlike read-only, the editable
    // chrome stays, because the field is coming back.
    expect(input).toHaveAttribute('aria-busy', 'true');
    expect(input).toHaveAttribute('readonly');
    expect(input.className).not.toContain('border-transparent');
  });

  it('dims a disabled field — the opposite signal from read-only', () => {
    render(<Input aria-label="Amount" disabled />);
    const input = screen.getByLabelText('Amount');
    expect(input).toBeDisabled();
    expect(input.className).toContain('disabled:opacity-50');
  });
});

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

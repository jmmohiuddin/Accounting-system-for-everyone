import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Select } from './select';
import { Textarea } from './textarea';

function accounts() {
  return (
    <>
      <option value="cash">Cash in hand</option>
      <option value="bank">Bank account</option>
    </>
  );
}

describe('Select — the §6.4 state contract', () => {
  it('still behaves as a plain native select', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Select aria-label="Paid from" onChange={onChange}>
        {accounts()}
      </Select>,
    );
    await user.selectOptions(screen.getByLabelText('Paid from'), 'bank');
    expect(onChange).toHaveBeenCalled();
  });

  it('renders an error inline, tied to the control (F-04/A-11)', () => {
    render(
      <Select aria-label="Paid from" error="Pick where the money came from.">
        {accounts()}
      </Select>,
    );
    const select = screen.getByLabelText('Paid from');
    const message = screen.getByRole('alert');
    expect(message).toHaveTextContent(/where the money came from/);
    expect(select.getAttribute('aria-describedby')).toContain(message.id);
    expect(select).toHaveAttribute('aria-invalid', 'true');
  });

  it('read-only keeps the value readable and refuses to change it (§6.4)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Select aria-label="Paid from" readOnly value="bank" onChange={onChange}>
        {accounts()}
      </Select>,
    );
    const select = screen.getByLabelText('Paid from');

    // HTML has no `readonly` for <select> — the attribute exists on <input>
    // and <textarea> and nowhere else. Using `disabled` instead would dim
    // the control and drop it from the tab order, which is exactly the
    // "Viewer feels broken rather than scoped" failure §6.4 names. So the
    // real select stays, focusable and announced, with the affordances that
    // promise it can be changed taken away.
    expect(select).not.toBeDisabled();
    expect(select).toHaveAttribute('aria-readonly', 'true');
    expect(select).toHaveValue('bank');
    expect(select.className.split(' ')).not.toContain('opacity-50');

    await user.keyboard('{Tab}');
    await user.keyboard('{ArrowDown}');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('drops the chevron when read-only, because the chevron IS the affordance', () => {
    const { container, rerender } = render(<Select aria-label="Paid from">{accounts()}</Select>);
    expect(container.querySelector('svg')).not.toBeNull();

    rerender(
      <Select aria-label="Paid from" readOnly>
        {accounts()}
      </Select>,
    );
    // A read-only value carrying a chevron promises a menu that will not
    // open.
    expect(container.querySelector('svg')).toBeNull();
  });
});

describe('Textarea — the §6.4 state contract', () => {
  it('renders an error inline and ties it to the field (F-04/A-11)', () => {
    render(<Textarea aria-label="Reason" error="Say why this is being corrected." />);
    const field = screen.getByLabelText('Reason');
    const message = screen.getByRole('alert');
    expect(field.getAttribute('aria-describedby')).toContain(message.id);
    expect(field).toHaveAttribute('aria-invalid', 'true');
  });

  it('renders a bare textarea when there is no error', () => {
    const { container } = render(<Textarea aria-label="Reason" />);
    expect(container.firstElementChild?.tagName).toBe('TEXTAREA');
  });

  it('renders read-only at full contrast, never dimmed (§6.4)', () => {
    render(<Textarea aria-label="Reason" readOnly value="Duplicate entry" onChange={() => {}} />);
    const field = screen.getByLabelText('Reason');
    expect(field.className.split(' ')).not.toContain('opacity-50');
    expect(field).toHaveAttribute('aria-readonly', 'true');
    // Kept at its minimum height so a Viewer's screen does not reflow
    // depending on how much someone happened to type.
    expect(field.className).toContain('min-h-[80px]');
  });
});

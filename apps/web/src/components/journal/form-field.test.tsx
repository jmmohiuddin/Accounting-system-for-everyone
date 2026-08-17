import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Input } from '@/components/ui/input.js';
import { FormField } from './form-field.js';

/**
 * A-11 is the rule these tests exist for, and the reason it kept being missed
 * is that the old markup *looked* right: label, control, message underneath.
 * Everything below is about the half that is invisible — whether the browser
 * knows the message belongs to the field.
 */
describe('FormField', () => {
  it('labels its control', () => {
    render(
      <FormField id="amount" label="Amount">
        <Input id="amount" />
      </FormField>,
    );

    expect(screen.getByLabelText('Amount')).toBeInTheDocument();
  });

  /**
   * A hint with no id is decoration: a screen-reader user tabbing into the
   * date field heard "Date, edit" and never "defaults to today". F-03 puts
   * the hint under the field; A-11's association is what makes it exist for
   * everyone who is not looking at it.
   */
  it('associates the hint with the control, not merely places it underneath', () => {
    render(
      <FormField id="entry-date" label="Date" hint="Defaults to today if left blank.">
        <Input id="entry-date" />
      </FormField>,
    );

    const control = screen.getByLabelText('Date');
    expect(control).toHaveAccessibleDescription('Defaults to today if left blank.');
  });

  /**
   * The failure this closes: six selects on a posting form, one of them
   * rejected, and nothing in the markup saying which. The reader hears the
   * error announced and then has to guess.
   */
  it('associates the error with the control and marks the control invalid', () => {
    render(
      <FormField id="category" label="Category" error="Pick a category before recording this.">
        <Input id="category" />
      </FormField>,
    );

    const control = screen.getByLabelText('Category');
    expect(control).toHaveAttribute('aria-invalid', 'true');
    expect(control.getAttribute('aria-describedby')).toBe('category-error');
    expect(document.getElementById('category-error')).toHaveTextContent(
      'Pick a category before recording this.',
    );
  });

  it('announces the error when it appears, and never as a toast (F-04, §11.2)', () => {
    render(
      <FormField id="amount" label="Amount" error="That is more than the account holds.">
        <Input id="amount" />
      </FormField>,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('That is more than the account holds.');
    // A-03/§17: a word beside the icon, because colour and a red triangle
    // carry nothing on a monochrome print or to a colour-blind reader.
    expect(alert).toHaveTextContent("Couldn't do that");
  });

  it('reads the error before the hint — what went wrong outranks how it works', () => {
    render(
      <FormField
        id="entry-date"
        label="Date"
        hint="Defaults to today if left blank."
        error="That date is inside a closed month."
      >
        <Input id="entry-date" />
      </FormField>,
    );

    const control = screen.getByLabelText('Date');
    const describedBy = control.getAttribute('aria-describedby') ?? '';
    expect(describedBy.split(' ')).toEqual(['entry-date-error', 'entry-date-hint']);
  });

  it('marks nothing invalid while there is no error', () => {
    render(
      <FormField id="amount" label="Amount" hint="Whole taka is fine.">
        <Input id="amount" />
      </FormField>,
    );

    expect(screen.getByLabelText('Amount')).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it("keeps a control's own description instead of replacing it", () => {
    render(
      <>
        <span id="external-note">Ask the bank first.</span>
        <FormField id="amount" label="Amount" hint="Whole taka is fine.">
          <Input id="amount" aria-describedby="external-note" />
        </FormField>
      </>,
    );

    const describedBy = screen.getByLabelText('Amount').getAttribute('aria-describedby') ?? '';
    expect(describedBy.split(' ')).toEqual(['amount-hint', 'external-note']);
  });
});

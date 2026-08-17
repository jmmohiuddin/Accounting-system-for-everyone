import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { findTier1Violations } from '@/mode';
import { ActionPicker, type ActionPickerGroup } from './action-picker.js';
import { recordActionGroups } from './record-actions.js';

const GROUPS: ActionPickerGroup[] = [
  {
    id: 'money-in',
    label: 'Money coming in',
    options: [
      { value: 'income', label: 'You were paid for something', description: 'A sale.' },
      { value: 'receipt', label: 'A customer settled up', description: 'They paid an invoice.' },
    ],
  },
  {
    id: 'money-out',
    label: 'Money going out',
    options: [
      {
        value: 'expense',
        label: 'You paid for something',
        description: 'A business cost.',
        keywords: ['receipt', 'bought'],
      },
    ],
  },
];

function Harness({ onValueChange }: { onValueChange?: (value: string) => void }) {
  const [value, setValue] = useState<string | null>(null);
  return (
    <ActionPicker
      label="What happened?"
      groups={GROUPS}
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onValueChange?.(next);
      }}
    />
  );
}

describe('ActionPicker', () => {
  /**
   * The rule this component exists to fix. What it replaced was a grid of
   * `aria-pressed` toggle buttons, which tells a screen-reader user that the
   * eight actions are eight independent switches — any number of which could
   * be on at once. They are mutually exclusive: picking one swaps the entire
   * form beneath it. §6.3 makes the same point about the Segmented Control.
   */
  it('is one radiogroup of exclusive options, never a row of independent toggles', () => {
    render(<Harness />);

    const group = screen.getByRole('radiogroup', { name: 'What happened?' });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    for (const radio of radios) {
      expect(radio).toHaveAttribute('aria-checked', 'false');
      expect(radio).not.toHaveAttribute('aria-pressed');
    }
  });

  /**
   * A `radiogroup` may not nest groups, so the grouping would be lost to
   * assistive tech if the headings were only visual. Composing the name from
   * the heading plus the label keeps "Money going out" attached to the option
   * without breaking the flat radiogroup structure.
   */
  it('reads the group heading as part of each option’s accessible name', () => {
    render(<Harness />);

    expect(
      screen.getByRole('radio', { name: 'Money going out You paid for something' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('radio', { name: 'Money coming in You were paid for something' }),
    ).toBeInTheDocument();
  });

  it('marks exactly one option checked once something is picked', async () => {
    const onValueChange = vi.fn();
    const user = userEvent.setup();
    render(<Harness onValueChange={onValueChange} />);

    await user.click(screen.getByRole('radio', { name: /You paid for something/ }));

    expect(onValueChange).toHaveBeenCalledWith('expense');
    expect(screen.getByRole('radio', { name: /You paid for something/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('radio', { name: /You were paid for something/ })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  /**
   * The whole picker is ONE tab stop — the WAI-ARIA roving-tabindex model.
   * Eight cards each in the tab order would put the form seven presses away
   * from the reader who chose the first card.
   */
  it('is a single tab stop, with the arrows walking every group in one pass', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const [first, second, third] = screen.getAllByRole('radio');
    await user.tab(); // the search field
    await user.tab(); // into the picker
    expect(first).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(second).toHaveFocus();

    // Across the group boundary without a second Tab.
    await user.keyboard('{ArrowDown}');
    expect(third).toHaveFocus();

    await user.keyboard('{Home}');
    expect(first).toHaveFocus();
    await user.keyboard('{End}');
    expect(third).toHaveFocus();
  });

  /**
   * Deliberately NOT the "selection follows focus" behaviour `SegmentedControl`
   * uses. There, arrowing past an option costs one re-render; here it mounts
   * and unmounts a whole posting form, discarding anything already typed into
   * the one the reader was actually filling in.
   */
  it('moves focus without selecting, and commits on Space', async () => {
    const onValueChange = vi.fn();
    const user = userEvent.setup();
    render(<Harness onValueChange={onValueChange} />);

    await user.tab();
    await user.tab();
    await user.keyboard('{ArrowDown}');
    expect(onValueChange).not.toHaveBeenCalled();

    await user.keyboard(' ');
    expect(onValueChange).toHaveBeenCalledWith('receipt');
  });

  it('searches the description and the keywords, not just the label', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    // "receipt" is nowhere in the expense card's visible text — it is the
    // word the reader reaches for, which is why keywords exist.
    await user.type(screen.getByLabelText('Search actions'), 'receipt');

    expect(screen.getByRole('radio', { name: /You paid for something/ })).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(1);

    // And the description is searched too, so a reader who remembers what the
    // card said rather than what it was called still finds it.
    await user.clear(screen.getByLabelText('Search actions'));
    await user.type(screen.getByLabelText('Search actions'), 'invoice');
    expect(screen.getByRole('radio', { name: /A customer settled up/ })).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(1);
  });

  it('announces how much the search narrowed things, for readers who cannot see it shrink', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    expect(screen.getByRole('status')).toHaveTextContent('3 actions');
    await user.type(screen.getByLabelText('Search actions'), 'bought');
    expect(screen.getByRole('status')).toHaveTextContent('1 of 3 actions match "bought"');
  });

  /**
   * §11.3: never a bare "No results" — icon, plain-language title, what would
   * appear here, and exactly one action, which must actually recover the
   * reader. A dead end on the first screen of the Record flow is the worst
   * place in the product to put one.
   */
  it('offers a way out when nothing matches, not a bare "no results"', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(screen.getByLabelText('Search actions'), 'zzzz');
    expect(screen.getByText('Nothing here matches that')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Clear the search' }));
    expect(screen.getAllByRole('radio')).toHaveLength(3);
  });

  /**
   * V-01: no Tier 1 term anywhere in Simple mode, and this is the first screen
   * a non-accountant ever reaches. The old picker labelled its cards with the
   * ledger's own type names.
   */
  it('speaks no Tier 1 vocabulary with the real Simple-mode catalogue', () => {
    const { container } = render(
      <ActionPicker
        label="What happened?"
        groups={recordActionGroups(true)}
        value={null}
        onValueChange={vi.fn()}
      />,
    );

    expect(findTier1Violations(container)).toEqual([]);
    // Every offerable action is on the picker, not just the common ones —
    // eight that post through `/journal/*` and six that run through a
    // register (FR-30). `record-actions.ts` proves that set is complete at
    // compile time; this proves it actually renders.
    //
    // A fifteenth action exists and is deliberately not counted here: the
    // manual multi-line entry (FR-40) is Accounting mode only, because its
    // form is a grid of debits and credits and neither word has an honest
    // Simple paraphrase. Its gating is asserted in `record-actions.test.ts`;
    // that it does NOT appear on this picker is half of the same fact.
    expect(screen.getAllByRole('radio')).toHaveLength(14);
  });

  /**
   * FR-37, as a test rather than as a comment.
   *
   * The catalogue must never offer an action the engine cannot post, and the
   * standing example is inventory (no `Product`, no `Inventory`, Phase 2).
   * That is tempting to add as a card that opens a form and fails on submit,
   * which is the exact failure FR-37 names — so the absence is asserted, and
   * this test is what has to be deleted, deliberately, on the day an engine
   * ships. (The other standing example used to be the free-form entry. It
   * has an engine now — `POST /journal/manual-entry` — and is offered.)
   */
  it('offers no stock action while there is no inventory engine (FR-37)', async () => {
    const user = userEvent.setup();
    render(
      <ActionPicker
        label="What happened?"
        groups={recordActionGroups(true)}
        value={null}
        onValueChange={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText('Search actions'), 'stock');
    // "Rent, stock, a repair" is in the expense card's own description, so
    // the word does match something — what must not exist is a card *for*
    // buying or selling stock.
    for (const radio of screen.queryAllByRole('radio')) {
      expect(radio).not.toHaveAccessibleName(/bought stock|sold stock/i);
    }
  });

  /**
   * FR-30 asks for "lent/borrowed" as one action. Only borrowing has an
   * engine (`POST /loans`), so the card commits to borrowing and the search
   * still has to catch a reader who typed the other half — otherwise "lent"
   * is a dead end on the first screen of the Record flow.
   */
  it('finds the loan card from "lent", while the card itself only claims borrowing', async () => {
    const user = userEvent.setup();
    render(
      <ActionPicker
        label="What happened?"
        groups={recordActionGroups(true)}
        value={null}
        onValueChange={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText('Search actions'), 'lent');
    const loan = screen.getByRole('radio', { name: /You borrowed money/ });
    expect(loan).toBeInTheDocument();
    expect(loan).not.toHaveAccessibleName(/you lent/i);
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { EntryExplanationDto } from '@nfos/shared';
import { EntryConfirmation } from './entry-confirmation.js';

const { getEntryExplanationMock, reverseJournalEntryMock } = vi.hoisted(() => ({
  getEntryExplanationMock: vi.fn(),
  reverseJournalEntryMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    entryExplanationApi: { getEntryExplanation: getEntryExplanationMock },
    journalApi: { ...actual.journalApi, reverseJournalEntry: reverseJournalEntryMock },
  };
});

/**
 * The contract this component lives by: every word and every figure on
 * screen came finished from the backend. So these tests hand it a
 * response and check the screen shows THAT — never that the component
 * worked something out. If a future change made the confirmation compose
 * its own sentence or add up its own total, the fixtures below would
 * still pass while the product quietly started lying, so they are
 * written to make that impossible: the fixture's wording is arbitrary,
 * and the assertions quote it.
 */

function explanation(overrides: Partial<EntryExplanationDto> = {}): EntryExplanationDto {
  return {
    entryId: 'je1',
    referenceNumber: 'JE-2026-000007',
    entryType: 'EXPENSE',
    date: '2026-03-04T00:00:00.000Z',
    headline: { text: 'You paid {amount} from City Bank current.', amount: '4500.00' },
    moneyLocationName: 'City Bank current',
    categoryName: 'Office Expenses',
    party: null,
    notes: [],
    balances: [
      {
        scope: 'MONEY_LOCATION',
        moneyAccountId: 'ma1',
        accountId: null,
        name: 'City Bank current',
        balance: '81300.00',
        sentence: { text: 'Your City Bank current balance is now {amount}.', amount: '81300.00' },
      },
      {
        scope: 'LEDGER_POSITION',
        moneyAccountId: null,
        accountId: 'a1',
        name: 'Office Expenses',
        balance: '19200.00',
        sentence: {
          text: 'You have spent {amount} on Office Expenses so far.',
          amount: '19200.00',
        },
      },
    ],
    lines: [
      {
        lineId: 'l1',
        accountId: 'gl-bank',
        accountName: 'Bank Account(s)',
        moneyAccountId: 'ma1',
        direction: 'DOWN',
        amount: '4500.00',
        sentence: { text: 'Your City Bank current went down by {amount}.', amount: '4500.00' },
      },
      {
        lineId: 'l2',
        accountId: 'a1',
        accountName: 'Office Expenses',
        moneyAccountId: null,
        direction: 'UP',
        amount: '4500.00',
        sentence: {
          text: 'Office Expenses went up by {amount} — this is what the money was spent on.',
          amount: '4500.00',
        },
      },
    ],
    ...overrides,
  };
}

/**
 * `ExplainedSentence` puts the figure in its own element so it can carry
 * `tabular-nums`, and Testing Library's default text matcher only reads an
 * element's DIRECT text children — so a whole sentence has to be matched
 * on the element that contains it, not on a string fragment.
 */
function sentence(text: string) {
  return (_content: string, element: Element | null) =>
    element?.tagName === 'SPAN' && element.textContent === text;
}

function renderConfirmation(onDone?: () => void) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <EntryConfirmation entryId="je1" onDone={onDone} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('EntryConfirmation', () => {
  it('leads with the backend headline, with the figure formatted into it', async () => {
    getEntryExplanationMock.mockResolvedValue(explanation());
    renderConfirmation();

    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: /You paid ৳ 4,500\.00 from City Bank current\./ }),
      ).toBeInTheDocument(),
    );
  });

  it('names the money location, the category and where things stand now', async () => {
    getEntryExplanationMock.mockResolvedValue(explanation());
    renderConfirmation();

    // PRD §16.2's acceptance criterion, all four parts on one screen.
    await waitFor(() => expect(screen.getByText('Where the money is')).toBeInTheDocument());
    expect(screen.getByText('What it was for')).toBeInTheDocument();
    expect(
      screen.getByText(sentence('Your City Bank current balance is now ৳ 81,300.00.')),
    ).toBeInTheDocument();
    expect(
      screen.getByText(sentence('You have spent ৳ 19,200.00 on Office Expenses so far.')),
    ).toBeInTheDocument();
  });

  it('hides the line-by-line detail until "Explain this" is asked for', async () => {
    getEntryExplanationMock.mockResolvedValue(explanation());
    const user = userEvent.setup();
    renderConfirmation();

    const toggle = await screen.findByRole('button', { name: /Explain this/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.getByText(
        sentence('Office Expenses went up by ৳ 4,500.00 — this is what the money was spent on.'),
      ),
    ).not.toBeVisible();

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByText(
        sentence('Office Expenses went up by ৳ 4,500.00 — this is what the money was spent on.'),
      ),
    ).toBeVisible();
    expect(
      screen.getByText(sentence('Your City Bank current went down by ৳ 4,500.00.')),
    ).toBeVisible();
  });

  it('shows the note that a receipt is not a second sale (FR-73)', async () => {
    getEntryExplanationMock.mockResolvedValue(
      explanation({
        headline: {
          text: 'Acme Ltd paid you {amount}, and it went into City Bank current.',
          amount: '25000.00',
        },
        party: { kind: 'CLIENT', id: 'c1', name: 'Acme Ltd' },
        notes: [
          "This isn't new income — you already counted this sale when you invoiced. This is the money arriving.",
        ],
      }),
    );
    renderConfirmation();

    await waitFor(() =>
      expect(
        screen.getByText(
          "This isn't new income — you already counted this sale when you invoiced. This is the money arriving.",
        ),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText('Acme Ltd')).toBeInTheDocument();
  });

  it('keeps the accountant view reachable and clearly named, never forced', async () => {
    getEntryExplanationMock.mockResolvedValue(explanation());
    renderConfirmation();

    const link = await screen.findByRole('link', { name: 'See the bookkeeping detail' });
    expect(link).toHaveAttribute('href', '/journal/je1');
  });

  it('runs the primary action without leaving the screen', async () => {
    getEntryExplanationMock.mockResolvedValue(explanation());
    const onDone = vi.fn();
    const user = userEvent.setup();
    renderConfirmation(onDone);

    await user.click(await screen.findByRole('button', { name: 'Done' }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('says the record is safe when the summary itself fails to load', async () => {
    getEntryExplanationMock.mockRejectedValue(new Error('network down'));
    renderConfirmation();

    // Inline, in the destructive colour, never a toast (Design System
    // §Forms) — and it must not imply the entry was lost.
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Your entry was recorded');
    expect(screen.getByRole('link', { name: 'Open the full record' })).toHaveAttribute(
      'href',
      '/journal/je1',
    );
  });

  /**
   * GAC-06 again, this time on the rendered page rather than on the
   * generated strings: the fixed labels this component supplies must be
   * as jargon-free as the sentences the backend sends.
   */
  /**
   * §11.1 part 2. The spec asks for before → after pairs; the API sends the
   * after figure and the posted lines, and this component will not subtract
   * one from the other to manufacture a "before" — a client doing decimal
   * arithmetic on money is how a confirmation starts disagreeing with the
   * books. Movement + resulting balance is the same information with no
   * figure on screen the ledger did not produce.
   */
  it('pairs how each balance moved with where it now stands', async () => {
    getEntryExplanationMock.mockResolvedValue(explanation());
    renderConfirmation();

    await waitFor(() => expect(screen.getByText('What changed')).toBeInTheDocument());

    // The bank line went DOWN by the entry's own figure, and the resulting
    // balance is the Balance Engine's, not a subtraction.
    const changed = screen.getByText('What changed').closest('section')!;
    expect(within(changed).getByText('City Bank current')).toBeInTheDocument();
    expect(within(changed).getAllByText(/went down by/).length).toBe(1);
    expect(within(changed).getAllByText(/went up by/).length).toBe(1);
    // The resulting balances are the Balance Engine's own figures, stated
    // once as the "now" half of the pair and once inside its sentence.
    expect(within(changed).getAllByText('৳ 81,300.00').length).toBe(2);
    expect(within(changed).getAllByText('৳ 19,200.00').length).toBe(2);
  });

  /**
   * §11.1 part 3, and the case that genuinely confuses people: an entry that
   * raises what you owe and touches no bank account. Someone who does not
   * know that goes looking for the payment that never left.
   */
  it('says what did not change when nothing moved in or out of a money location', async () => {
    getEntryExplanationMock.mockResolvedValue(
      explanation({
        headline: { text: 'You recorded a bill for {amount}.', amount: '4500.00' },
        moneyLocationName: null,
        balances: [
          {
            scope: 'LEDGER_POSITION',
            moneyAccountId: null,
            accountId: 'a1',
            name: 'Money you owe',
            balance: '19200.00',
            sentence: { text: 'You now owe {amount} in total.', amount: '19200.00' },
          },
        ],
        lines: [
          {
            lineId: 'l1',
            accountId: 'a1',
            accountName: 'Money you owe',
            moneyAccountId: null,
            direction: 'UP',
            amount: '4500.00',
            sentence: { text: 'What you owe went up by {amount}.', amount: '4500.00' },
          },
        ],
      }),
    );
    renderConfirmation();

    await waitFor(() => expect(screen.getByText("What didn't change")).toBeInTheDocument());
    expect(screen.getByText(/Money on hand — no change/)).toBeInTheDocument();
  });

  it('claims nothing about what did not change when money did move', async () => {
    getEntryExplanationMock.mockResolvedValue(explanation());
    renderConfirmation();

    await waitFor(() => expect(screen.getByText('What changed')).toBeInTheDocument());
    // Saying "money on hand: no change" about an entry that emptied a bank
    // account would be worse than saying nothing at all.
    expect(screen.queryByText("What didn't change")).not.toBeInTheDocument();
  });

  /**
   * CP-04. The word matters as much as the mechanism: an owner who reads
   * "delete" believes the entry is gone, and an auditor who finds it later
   * has been misled by the interface rather than by the books.
   */
  it('offers undo as a correction, never as a deletion, and posts a reversal', async () => {
    getEntryExplanationMock.mockResolvedValue(explanation());
    reverseJournalEntryMock.mockResolvedValue({
      reversalOfOriginal: { ...explanation(), id: 'je-correction' },
      reversalOfAllocation: null,
    });
    const user = userEvent.setup();
    const { container } = renderConfirmation();

    const undo = await screen.findByRole('button', { name: /Undo this with a correction/ });
    expect(container.textContent?.toLowerCase()).not.toContain('delete');

    await user.click(undo);
    expect(screen.getByText(/Nothing is deleted/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Record the correction' }));
    await waitFor(() => expect(reverseJournalEntryMock).toHaveBeenCalledWith('je1', undefined));
  });

  /** CP-01 again, after the undo: what is on screen is what is now stored. */
  it('explains the correction once it is posted, not the entry it cancelled', async () => {
    getEntryExplanationMock.mockImplementation((id: string) =>
      Promise.resolve(
        id === 'je-correction'
          ? explanation({
              entryId: 'je-correction',
              entryType: 'REVERSAL',
              headline: { text: 'That has been cancelled out.', amount: null },
            })
          : explanation(),
      ),
    );
    reverseJournalEntryMock.mockResolvedValue({
      reversalOfOriginal: { id: 'je-correction' },
      reversalOfAllocation: null,
    });
    const user = userEvent.setup();
    renderConfirmation();

    await user.click(await screen.findByRole('button', { name: /Undo this with a correction/ }));
    await user.click(screen.getByRole('button', { name: 'Record the correction' }));

    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'That has been cancelled out.' }),
      ).toBeInTheDocument(),
    );
    // BR-02: a correction can never itself be corrected.
    expect(screen.queryByRole('button', { name: /Undo this/ })).not.toBeInTheDocument();
  });

  /**
   * A-07. The panel replaces what used to be a toast, and a toast at least
   * announced itself. The live region is rendered in every branch at the same
   * position so the announcement fires when its text changes rather than when
   * the element appears — a live region created together with its content is
   * announced unreliably or not at all.
   */
  it('announces the outcome to a screen reader (A-07)', async () => {
    getEntryExplanationMock.mockResolvedValue(explanation());
    renderConfirmation();

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Saved. You paid ৳ 4,500.00 from City Bank current.',
      ),
    );
  });

  it('shows no accounting vocabulary of its own', async () => {
    getEntryExplanationMock.mockResolvedValue(explanation());
    const user = userEvent.setup();
    const { container } = renderConfirmation(vi.fn());

    await user.click(await screen.findByRole('button', { name: /Explain this/ }));

    // "Bank Account(s)" is an account NAME, not vocabulary — Simple Mode
    // is required to show names — so the sweep runs on visible text,
    // which never renders `accountName` on its own.
    const visible = (container.textContent ?? '').toLowerCase();
    for (const word of ['debit', 'credit', 'journal', 'ledger', 'chart of accounts']) {
      expect(visible, `the confirmation leaks "${word}"`).not.toContain(word);
    }
  });
});

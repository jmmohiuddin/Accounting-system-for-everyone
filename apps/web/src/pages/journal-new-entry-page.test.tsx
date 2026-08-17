import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { EntryExplanationDto, JournalEntryDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { LearningProvider, type AppMode } from '@/components/learning';
import { JournalNewEntryPage } from './journal-new-entry-page.js';

const {
  listMoneyAccountsMock,
  listAccountsMock,
  recordExpenseMock,
  getEntryExplanationMock,
  listVendorsMock,
} = vi.hoisted(() => ({
  listMoneyAccountsMock: vi.fn(),
  listAccountsMock: vi.fn(),
  recordExpenseMock: vi.fn(),
  getEntryExplanationMock: vi.fn(),
  listVendorsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    accountsApi: { listAccounts: listAccountsMock },
    // Every other posting endpoint stays the real SDK function — none of
    // them are ever invoked unless that form is actually submitted, which
    // these tests never do for anything but Expense.
    journalApi: { ...actual.journalApi, recordExpense: recordExpenseMock },
    entryExplanationApi: { getEntryExplanation: getEntryExplanationMock },
    vendorDueApi: { ...actual.vendorDueApi, listVendors: listVendorsMock },
  };
});

function postedExpense(): JournalEntryDto {
  return {
    id: 'je1',
    referenceNumber: 'JE-2026-000001',
    entryType: 'EXPENSE',
    entryDate: '2026-01-01T00:00:00.000Z',
    serverCreatedAt: '2026-01-01T00:00:00.000Z',
    createdByFounderId: 'f1',
    reason: null,
    reversalOfEntryId: null,
    reversedByEntryId: null,
    sourceEntryId: null,
    sourceType: null,
    sourceId: null,
    lines: [],
  };
}

/** What the backend says the posted entry did. The page never composes
 * any of this itself — it renders these strings as they arrive, which is
 * exactly what the assertions below pin down. */
function explanationOfPostedExpense(): EntryExplanationDto {
  return {
    entryId: 'je1',
    referenceNumber: 'JE-2026-000001',
    entryType: 'EXPENSE',
    date: '2026-01-01T00:00:00.000Z',
    headline: { text: 'You paid {amount} from Main Bank.', amount: '4500.00' },
    moneyLocationName: 'Main Bank',
    categoryName: 'Tooling & Subscriptions',
    party: null,
    notes: [],
    balances: [
      {
        scope: 'MONEY_LOCATION',
        moneyAccountId: 'ma1',
        accountId: null,
        name: 'Main Bank',
        balance: '81300.00',
        sentence: { text: 'Your Main Bank balance is now {amount}.', amount: '81300.00' },
      },
    ],
    lines: [
      {
        lineId: 'l1',
        accountId: 'a1',
        accountName: 'Tooling & Subscriptions',
        moneyAccountId: null,
        direction: 'UP',
        amount: '4500.00',
        sentence: {
          text: 'Tooling & Subscriptions went up by {amount} — this is what the money was spent on.',
          amount: '4500.00',
        },
      },
    ],
  };
}

function renderPage(mode: AppMode = 'simple') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <LearningProvider mode={mode}>
        <NotificationProvider>
          <MemoryRouter initialEntries={['/journal/new']}>
            <Routes>
              <Route path="/journal/new" element={<JournalNewEntryPage />} />
              <Route path="/journal/:id" element={<div>Detail page for the posted entry</div>} />
              <Route path="/journal" element={<div>Journal List Page</div>} />
            </Routes>
          </MemoryRouter>
        </NotificationProvider>
      </LearningProvider>
    </QueryClientProvider>,
  );
}

/** The Simple-mode card for the Expense action (see `record-actions.ts`). */
const EXPENSE_CARD = /You paid for something the business needed/;

describe('JournalNewEntryPage', () => {
  it('shows no form until an action is picked', () => {
    renderPage();
    expect(screen.queryByRole('button', { name: 'Record this' })).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Back to what you have recorded' }),
    ).toBeInTheDocument();
  });

  it('picking an action renders its form; Cancel returns to the picker', async () => {
    listMoneyAccountsMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([]);
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('radio', { name: EXPENSE_CARD }));
    expect(screen.getByText('Record an Expense')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Record an Expense')).not.toBeInTheDocument();
  });

  it('posting an entry confirms what it did in plain language, not on the accountant view', async () => {
    listMoneyAccountsMock.mockResolvedValue([
      { id: 'ma1', type: 'BANK', name: 'Main Bank', balance: '0.00', archivedAt: null },
    ]);
    listAccountsMock.mockResolvedValue([
      {
        id: 'a1',
        code: '6200',
        name: 'Tooling & Subscriptions',
        type: 'EXPENSE',
        equitySubtype: null,
        founderId: null,
        archivedAt: null,
      },
    ]);
    recordExpenseMock.mockResolvedValue(postedExpense());
    getEntryExplanationMock.mockResolvedValue(explanationOfPostedExpense());
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('radio', { name: EXPENSE_CARD }));
    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Category'), '6200');
    await user.selectOptions(screen.getByLabelText('Paid from'), 'ma1');
    await user.type(screen.getByLabelText('Amount'), '10.00');
    await user.click(screen.getByRole('button', { name: 'Record this' }));

    // The headline the backend wrote, with the figure it sent formatted
    // into place — and NOT the journal detail page the app used to jump
    // to (FR-32, audit AUD-32).
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: /You paid ৳ 4,500\.00 from Main Bank\./ }),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText('Detail page for the posted entry')).not.toBeInTheDocument();

    // The explanation is fetched by the posted entry's own id — the only
    // thing this client is allowed to know about it.
    expect(getEntryExplanationMock).toHaveBeenCalledWith('je1');

    // The accountant's view stays available, one clearly-named click away.
    expect(screen.getByRole('link', { name: 'See the bookkeeping detail' })).toHaveAttribute(
      'href',
      '/journal/je1',
    );
  });

  /**
   * FR-35 — repeating what you just did, in one tap. Someone entering a day's
   * receipts records eight expenses in a row, and sending them back through the
   * picker each time is seven pointless choices. The two actions are different
   * on purpose: one keeps the form, the other abandons it.
   */
  it('offers both "another like this" (same form) and "something else" (back to the picker)', async () => {
    listMoneyAccountsMock.mockResolvedValue([
      { id: 'ma1', type: 'BANK', name: 'Main Bank', balance: '0.00', archivedAt: null },
    ]);
    listAccountsMock.mockResolvedValue([
      {
        id: 'a1',
        code: '6200',
        name: 'Tooling & Subscriptions',
        type: 'EXPENSE',
        equitySubtype: null,
        founderId: null,
        archivedAt: null,
      },
    ]);
    recordExpenseMock.mockResolvedValue(postedExpense());
    getEntryExplanationMock.mockResolvedValue(explanationOfPostedExpense());
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('radio', { name: EXPENSE_CARD }));
    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Category'), '6200');
    await user.selectOptions(screen.getByLabelText('Paid from'), 'ma1');
    await user.type(screen.getByLabelText('Amount'), '10.00');
    await user.click(screen.getByRole('button', { name: 'Record this' }));

    await user.click(await screen.findByRole('button', { name: 'Record another like this' }));
    // Straight back into the same form — the picker is not in the way.
    expect(screen.getByText('Record an Expense')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Record an Expense')).not.toBeInTheDocument();
  });

  /**
   * FR-30. Selling on credit, accepting a bill, paying a bill, taking a
   * customer's payment and buying equipment all had working engines and were
   * reachable only by first finding the right customer, vendor or asset. The
   * Record flow now asks the one question those pages never have to.
   */
  it('routes a register-backed action at its own engine, asking only for the context', async () => {
    listVendorsMock.mockResolvedValue([{ id: 'v1', name: 'Padma Supplies' }]);
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('radio', { name: /A supplier sent you a bill/ }));

    await waitFor(() => expect(screen.getByText('Who sent you the bill?')).toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Padma Supplies' })).toBeInTheDocument(),
    );
  });

  /**
   * FR-40 — the fifteenth action, and the third KIND of action.
   *
   * `ManualEntryForm` is neither a fixed-shape `/journal/*` form nor a
   * register, so the page has a third branch for it. These two tests are the
   * pair that matters: it mounts for an accountant, and a Simple-mode reader
   * cannot reach it at all — its form is a grid of debits and credits, and
   * neither word has an honest Simple paraphrase (§13.3, V-01b).
   */
  it('mounts the manual multi-line form when an accountant picks it', async () => {
    listMoneyAccountsMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([]);
    const user = userEvent.setup();
    renderPage('accounting');

    await user.click(screen.getByRole('radio', { name: /Manual Entry/ }));

    expect(screen.getByLabelText('Account, line 1')).toBeInTheDocument();
    expect(screen.getByLabelText('Debit, line 2')).toBeInTheDocument();
    // Held closed until the two sides agree; the reason sits under the
    // running total rather than behind the button.
    expect(screen.getByRole('button', { name: 'Post entry' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Account, line 1')).not.toBeInTheDocument();
  });

  it('does not offer it in Simple mode at all', () => {
    renderPage();
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio).not.toHaveAccessibleName(/manual entry|something none of the others/i);
    }
  });
});

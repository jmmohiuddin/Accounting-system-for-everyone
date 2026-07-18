import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { JournalEntryDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { JournalNewEntryPage } from './journal-new-entry-page.js';

const { listMoneyAccountsMock, listAccountsMock, recordExpenseMock } = vi.hoisted(() => ({
  listMoneyAccountsMock: vi.fn(),
  listAccountsMock: vi.fn(),
  recordExpenseMock: vi.fn(),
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
    sourceEntryId: null,
    lines: [],
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/journal/new']}>
          <Routes>
            <Route path="/journal/new" element={<JournalNewEntryPage />} />
            <Route path="/journal/:id" element={<div>Detail page for the posted entry</div>} />
            <Route path="/journal" element={<div>Journal List Page</div>} />
          </Routes>
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('JournalNewEntryPage', () => {
  it('shows no form until a kind is picked', () => {
    renderPage();
    expect(screen.queryByRole('button', { name: 'Post entry' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to Journal' })).toBeInTheDocument();
  });

  it('picking Expense renders the Expense form; Cancel returns to the picker', async () => {
    listMoneyAccountsMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([]);
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: /^Expense/ }));
    expect(screen.getByText('Record an Expense')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Record an Expense')).not.toBeInTheDocument();
  });

  it('posting an entry navigates to its detail page', async () => {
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
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: /^Expense/ }));
    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Category'), '6200');
    await user.selectOptions(screen.getByLabelText('Paid from'), 'ma1');
    await user.type(screen.getByLabelText('Amount'), '10.00');
    await user.click(screen.getByRole('button', { name: 'Post entry' }));

    await waitFor(() =>
      expect(screen.getByText('Detail page for the posted entry')).toBeInTheDocument(),
    );
  });
});

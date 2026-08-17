import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { MoneyAccountDto, OfficeExpenseDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { OfficeExpensesPage } from './office-expenses-page.js';

const { listOfficeExpensesMock, createOfficeExpenseMock, listMoneyAccountsMock } = vi.hoisted(
  () => ({
    listOfficeExpensesMock: vi.fn(),
    createOfficeExpenseMock: vi.fn(),
    listMoneyAccountsMock: vi.fn(),
  }),
);
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    officeExpensesApi: {
      listOfficeExpenses: listOfficeExpensesMock,
      createOfficeExpense: createOfficeExpenseMock,
    },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
  };
});

function officeExpense(overrides: Partial<OfficeExpenseDto> = {}): OfficeExpenseDto {
  return {
    id: 'expense-1',
    date: '2026-08-01T00:00:00.000Z',
    category: 'Internet',
    description: 'Monthly office internet',
    amount: '1500.00',
    moneyAccountId: 'ma1',
    responsiblePerson: 'Maruf',
    note: null,
    journalEntryId: 'entry-1',
    createdByFounderId: 'founder-1',
    archivedAt: null,
    createdAt: '2026-08-01T00:00:00.000Z',
    ...overrides,
  };
}

function moneyAccount(): MoneyAccountDto {
  return { id: 'ma1', type: 'BANK', name: 'Main Bank', balance: '0.00', archivedAt: null };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/office-expenses']}>
          <OfficeExpensesPage />
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('OfficeExpensesPage', () => {
  it('shows the empty state when no expenses exist yet', async () => {
    listOfficeExpensesMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('No office expenses yet')).toBeInTheDocument());
  });

  it('lists every office expense with its category and amount', async () => {
    listOfficeExpensesMock.mockResolvedValue([officeExpense()]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Internet')).toBeInTheDocument());
    expect(screen.getByText('৳ 1,500.00')).toBeInTheDocument();
    expect(screen.getByText('Maruf')).toBeInTheDocument();
  });

  it('recording an expense posts category/amount/money account/responsible person', async () => {
    listOfficeExpensesMock.mockResolvedValueOnce([]).mockResolvedValueOnce([officeExpense()]);
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    createOfficeExpenseMock.mockResolvedValue(officeExpense());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('No office expenses yet')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'New Expense' })[0]!);
    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());

    await user.type(screen.getByLabelText('Category'), 'Internet');
    await user.type(screen.getByLabelText('Amount'), '1500.00');
    await user.selectOptions(screen.getByLabelText('Paid from'), 'ma1');
    await user.type(screen.getByLabelText('Responsible person'), 'Maruf');
    await user.click(screen.getByRole('button', { name: 'Record Expense' }));

    await waitFor(() =>
      expect(createOfficeExpenseMock).toHaveBeenCalledWith({
        category: 'Internet',
        description: undefined,
        amount: '1500.00',
        moneyAccountId: 'ma1',
        responsiblePerson: 'Maruf',
        note: undefined,
      }),
    );
  });
});

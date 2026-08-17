import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { AccountSummaryDto, BudgetDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { BudgetsPage } from './budgets-page.js';

const { listBudgetsMock, createBudgetMock, updateBudgetMock, archiveBudgetMock, listAccountsMock } =
  vi.hoisted(() => ({
    listBudgetsMock: vi.fn(),
    createBudgetMock: vi.fn(),
    updateBudgetMock: vi.fn(),
    archiveBudgetMock: vi.fn(),
    listAccountsMock: vi.fn(),
  }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    budgetsApi: {
      listBudgets: listBudgetsMock,
      createBudget: createBudgetMock,
      updateBudget: updateBudgetMock,
      archiveBudget: archiveBudgetMock,
    },
    accountsApi: { listAccounts: listAccountsMock },
  };
});

function budget(overrides: Partial<BudgetDto> = {}): BudgetDto {
  return {
    id: 'budget-1',
    categoryAccountId: 'account-1',
    categoryAccountCode: '6100',
    categoryAccountName: 'Office Supplies',
    month: '2026-08-01T00:00:00.000Z',
    amount: '1000.00',
    used: '450.00',
    remaining: '550.00',
    usedPercentage: 45,
    status: 'OK',
    createdByFounderId: 'founder-1',
    archivedAt: null,
    createdAt: '2026-08-01T00:00:00.000Z',
    ...overrides,
  };
}

function expenseAccount(): AccountSummaryDto {
  return {
    id: 'account-1',
    code: '6100',
    name: 'Office Supplies',
    type: 'EXPENSE',
    equitySubtype: null,
    founderId: null,
    archivedAt: null,
    systemRole: null,
    liquidityClass: null,
    incomeStatementClass: null,
    cashFlowClass: null,
    parentAccountId: null,
    isContra: false,
    contraOfAccountId: null,
    isSystem: false,
    normalBalance: 'DEBIT',
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/budgets']}>
          <BudgetsPage />
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('BudgetsPage', () => {
  it('shows the empty state when no budgets exist for the selected month', async () => {
    listBudgetsMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('No budgets for this month')).toBeInTheDocument());
  });

  it('lists a budget with its used/remaining/status', async () => {
    listBudgetsMock.mockResolvedValue([budget()]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Office Supplies')).toBeInTheDocument());
    expect(screen.getByText('৳ 1,000.00')).toBeInTheDocument();
    expect(screen.getByText('৳ 450.00')).toBeInTheDocument();
    expect(screen.getByText('৳ 550.00')).toBeInTheDocument();
    expect(screen.getByText('On track')).toBeInTheDocument();
  });

  it('shows an "Over budget" badge when status is EXCEEDED', async () => {
    listBudgetsMock.mockResolvedValue([
      budget({ status: 'EXCEEDED', used: '1200.00', remaining: '-200.00', usedPercentage: 120 }),
    ]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Over budget')).toBeInTheDocument());
  });

  it('creating a Budget posts category/month/amount', async () => {
    listBudgetsMock.mockResolvedValueOnce([]).mockResolvedValueOnce([budget()]);
    listAccountsMock.mockResolvedValue([expenseAccount()]);
    createBudgetMock.mockResolvedValue(budget());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('No budgets for this month')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'New Budget' })[0]!);
    // The account's own name with no code beside it: this dialog renders in
    // the default (Simple) mode, where an account code is a Tier 1 term
    // (V-01), and `AccountSelect` now gates the code on the mode.
    await waitFor(() => expect(screen.getAllByText('Office Supplies').length).toBeGreaterThan(0));

    await user.selectOptions(screen.getByLabelText('Category'), '6100');
    await user.type(screen.getByLabelText('Budget amount'), '1000.00');
    await user.click(screen.getByRole('button', { name: 'Create Budget' }));

    await waitFor(() =>
      expect(createBudgetMock).toHaveBeenCalledWith(
        expect.objectContaining({ categoryAccountCode: '6100', amount: '1000.00' }),
      ),
    );
  });

  it('editing a Budget updates only the amount', async () => {
    listBudgetsMock.mockResolvedValue([budget()]);
    updateBudgetMock.mockResolvedValue(budget({ amount: '1200.00' }));
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Office Supplies')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const amountInput = await screen.findByLabelText('Budget amount');
    await user.clear(amountInput);
    await user.type(amountInput, '1200.00');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(updateBudgetMock).toHaveBeenCalledWith('budget-1', { amount: '1200.00' }),
    );
  });

  it('archiving a Budget requires confirmation', async () => {
    listBudgetsMock.mockResolvedValue([budget()]);
    archiveBudgetMock.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Office Supplies')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(screen.getByText('Archive this Budget?')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Archive' }));

    await waitFor(() => expect(archiveBudgetMock).toHaveBeenCalledWith('budget-1'));
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { MoneyAccountDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { MoneyAccountsPage } from './money-accounts-page.js';

const { listMoneyAccountsMock } = vi.hoisted(() => ({ listMoneyAccountsMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock } };
});

function account(overrides: Partial<MoneyAccountDto> = {}): MoneyAccountDto {
  return {
    id: 'ma1',
    type: 'BANK',
    name: 'Main Bank',
    balance: '1000.00',
    archivedAt: null,
    ...overrides,
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/money-accounts']}>
          <MoneyAccountsPage />
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('MoneyAccountsPage', () => {
  it('renders a row per account once the list resolves', async () => {
    listMoneyAccountsMock.mockResolvedValue([account()]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
  });

  it('shows the empty state (no filters bar) when there are no accounts at all', async () => {
    listMoneyAccountsMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('No money accounts yet')).toBeInTheDocument());
    expect(screen.queryByLabelText('Search')).not.toBeInTheDocument();
  });

  it('defaults to hiding archived accounts (Status: Active)', async () => {
    listMoneyAccountsMock.mockResolvedValue([
      account(),
      account({ id: 'ma2', name: 'Old Cash Box', archivedAt: '2026-01-01T00:00:00.000Z' }),
    ]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    expect(screen.queryByText('Old Cash Box')).not.toBeInTheDocument();
  });

  it('search narrows the visible list by name', async () => {
    listMoneyAccountsMock.mockResolvedValue([
      account(),
      account({ id: 'ma2', name: 'Petty Cash' }),
    ]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Search'), 'Petty');

    expect(screen.queryByText('Main Bank')).not.toBeInTheDocument();
    expect(screen.getByText('Petty Cash')).toBeInTheDocument();
  });

  it('opens the Create dialog from the New Account button', async () => {
    listMoneyAccountsMock.mockResolvedValue([]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('No money accounts yet')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'New Account' })[0]!);

    expect(screen.getByText('New Money Account')).toBeInTheDocument();
  });
});

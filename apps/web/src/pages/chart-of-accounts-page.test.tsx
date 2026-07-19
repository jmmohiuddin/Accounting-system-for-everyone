import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { AccountSummaryDto } from '@nfos/shared';
import { ChartOfAccountsPage } from './chart-of-accounts-page.js';

const { listAccountsMock, listFoundersMock } = vi.hoisted(() => ({
  listAccountsMock: vi.fn(),
  listFoundersMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    accountsApi: { listAccounts: listAccountsMock },
    foundersApi: { listFounders: listFoundersMock },
  };
});

function account(overrides: Partial<AccountSummaryDto> = {}): AccountSummaryDto {
  return {
    id: 'a1',
    code: '6200',
    name: 'Tooling & Subscriptions',
    type: 'EXPENSE',
    equitySubtype: null,
    founderId: null,
    archivedAt: null,
    ...overrides,
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/chart-of-accounts']}>
        <ChartOfAccountsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ChartOfAccountsPage', () => {
  it('renders a row per account once the list resolves', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([account()]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
  });

  it('shows the empty state (no filters bar) when there are no accounts at all', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('No accounts found')).toBeInTheDocument());
    expect(screen.queryByLabelText('Search')).not.toBeInTheDocument();
  });

  it('defaults to hiding archived accounts (Status: Active)', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([
      account(),
      account({
        id: 'a2',
        code: '6299',
        name: 'Discontinued Category',
        archivedAt: '2026-01-01T00:00:00.000Z',
      }),
    ]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    expect(screen.queryByText('Discontinued Category')).not.toBeInTheDocument();
  });

  it('search narrows the visible list by name or code', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([
      account(),
      account({ id: 'a2', code: '4000', name: 'Client Revenue', type: 'REVENUE' }),
    ]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Search'), '4000');

    expect(screen.queryByText('Tooling & Subscriptions')).not.toBeInTheDocument();
    expect(screen.getByText('Client Revenue')).toBeInTheDocument();
  });

  it('type filter narrows the visible list', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([
      account(),
      account({ id: 'a2', code: '4000', name: 'Client Revenue', type: 'REVENUE' }),
    ]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Client Revenue')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Type'), 'Revenue');

    expect(screen.queryByText('Tooling & Subscriptions')).not.toBeInTheDocument();
    expect(screen.getByText('Client Revenue')).toBeInTheDocument();
  });

  it('no hierarchy or tree control is rendered — the table is flat', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([account()]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    expect(screen.queryByRole('treegrid')).not.toBeInTheDocument();
    expect(screen.queryByRole('tree')).not.toBeInTheDocument();
  });
});

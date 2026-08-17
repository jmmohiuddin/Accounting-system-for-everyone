import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { FounderSummaryDto, MoneyAccountDto, MoneyDepositDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { MoneyDepositsPage } from './money-deposits-page.js';

const { listMoneyDepositsMock, createMoneyDepositMock, listMoneyAccountsMock, listFoundersMock } =
  vi.hoisted(() => ({
    listMoneyDepositsMock: vi.fn(),
    createMoneyDepositMock: vi.fn(),
    listMoneyAccountsMock: vi.fn(),
    listFoundersMock: vi.fn(),
  }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    moneyDepositsApi: {
      listMoneyDeposits: listMoneyDepositsMock,
      createMoneyDeposit: createMoneyDepositMock,
    },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    foundersApi: { listFounders: listFoundersMock },
  };
});

function moneyDeposit(overrides: Partial<MoneyDepositDto> = {}): MoneyDepositDto {
  return {
    id: 'deposit-1',
    date: '2026-08-12T00:00:00.000Z',
    amount: '50000.00',
    moneyAccountId: 'ma1',
    reason: 'OWNER_CAPITAL',
    relatedFounderId: 'founder-1',
    note: null,
    journalEntryId: 'entry-1',
    createdByFounderId: 'founder-1',
    archivedAt: null,
    createdAt: '2026-08-12T00:00:00.000Z',
    ...overrides,
  };
}

function moneyAccount(): MoneyAccountDto {
  return { id: 'ma1', type: 'BANK', name: 'Main Bank', balance: '0.00', archivedAt: null };
}

function founder(): FounderSummaryDto {
  return { id: 'founder-1', name: 'Abul Bashar Maruf', mfaEnabled: false };
}

function renderPage() {
  listFoundersMock.mockResolvedValue([founder()]);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/money-added']}>
          <MoneyDepositsPage />
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('MoneyDepositsPage', () => {
  it('shows the empty state when nothing has been added yet', async () => {
    listMoneyDepositsMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('No money added yet')).toBeInTheDocument());
  });

  it('lists a deposit with its plain-language reason, founder, and amount', async () => {
    listMoneyDepositsMock.mockResolvedValue([moneyDeposit()]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Owner Money (Capital)')).toBeInTheDocument());
    expect(screen.getByText('৳ 50,000.00')).toBeInTheDocument();
    expect(screen.getByText('Abul Bashar Maruf')).toBeInTheDocument();
  });

  it('adding money for Owner Capital posts amount/money account/reason/related founder', async () => {
    listMoneyDepositsMock.mockResolvedValueOnce([]).mockResolvedValueOnce([moneyDeposit()]);
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    createMoneyDepositMock.mockResolvedValue(moneyDeposit());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('No money added yet')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'Add Money' })[0]!);
    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());

    // Reason defaults to Owner Money (Capital), which requires a founder.
    await waitFor(() => expect(screen.getByLabelText('Which founder')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Amount'), '50000.00');
    await user.selectOptions(screen.getByLabelText('Added to'), 'ma1');
    await user.selectOptions(screen.getByLabelText('Which founder'), 'founder-1');
    await user.click(screen.getByRole('button', { name: 'Add Money' }));

    await waitFor(() =>
      expect(createMoneyDepositMock).toHaveBeenCalledWith({
        amount: '50000.00',
        moneyAccountId: 'ma1',
        reason: 'OWNER_CAPITAL',
        relatedFounderId: 'founder-1',
        note: undefined,
      }),
    );
  });

  it('adding money for Other Income does not require a founder', async () => {
    listMoneyDepositsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    createMoneyDepositMock.mockResolvedValue(
      moneyDeposit({ reason: 'OTHER_INCOME', relatedFounderId: null }),
    );
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('No money added yet')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'Add Money' })[0]!);
    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());

    await user.selectOptions(screen.getByLabelText('Where did this come from'), 'OTHER_INCOME');
    expect(screen.queryByLabelText('Which founder')).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Amount'), '500.00');
    await user.selectOptions(screen.getByLabelText('Added to'), 'ma1');
    await user.click(screen.getByRole('button', { name: 'Add Money' }));

    await waitFor(() =>
      expect(createMoneyDepositMock).toHaveBeenCalledWith({
        amount: '500.00',
        moneyAccountId: 'ma1',
        reason: 'OTHER_INCOME',
        relatedFounderId: undefined,
        note: undefined,
      }),
    );
  });
});

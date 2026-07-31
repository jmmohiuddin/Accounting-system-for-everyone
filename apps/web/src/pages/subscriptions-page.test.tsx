import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type {
  AccountSummaryDto,
  FounderSummaryDto,
  MoneyAccountDto,
  SubscriptionDto,
  SubscriptionListResponseDto,
  VendorDto,
} from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { SubscriptionsPage } from './subscriptions-page.js';

const {
  listSubscriptionsMock,
  createSubscriptionMock,
  listVendorsMock,
  listAccountsMock,
  listMoneyAccountsMock,
  listFoundersMock,
} = vi.hoisted(() => ({
  listSubscriptionsMock: vi.fn(),
  createSubscriptionMock: vi.fn(),
  listVendorsMock: vi.fn(),
  listAccountsMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
  listFoundersMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    subscriptionsApi: {
      listSubscriptions: listSubscriptionsMock,
      createSubscription: createSubscriptionMock,
    },
    vendorDueApi: { listVendors: listVendorsMock },
    accountsApi: { listAccounts: listAccountsMock },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    foundersApi: { listFounders: listFoundersMock },
  };
});

function subscription(overrides: Partial<SubscriptionDto> = {}): SubscriptionDto {
  return {
    id: 'sub-1',
    name: 'GitHub',
    vendorId: null,
    categoryAccountId: 'acc-1',
    amount: '500.00',
    cycle: 'MONTHLY',
    nextRenewalDate: '2027-01-01T00:00:00.000Z',
    moneyAccountId: 'ma1',
    owningFounderId: 'founder-1',
    createdByFounderId: 'founder-1',
    archivedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    ...overrides,
  };
}

function listResponse(
  items: SubscriptionDto[],
  reminderWindowDays = 14,
): SubscriptionListResponseDto {
  return { items, reminderWindowDays };
}

function vendor(): VendorDto {
  return {
    id: 'vendor-1',
    name: 'Acme Cloud',
    contactInfo: null,
    archivedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
  };
}

function account(): AccountSummaryDto {
  return {
    id: 'acc-1',
    code: '6200',
    name: 'Tooling & Subscriptions',
    type: 'EXPENSE',
    equitySubtype: null,
    founderId: null,
    archivedAt: null,
  };
}

function moneyAccount(): MoneyAccountDto {
  return { id: 'ma1', type: 'BANK', name: 'Main Bank', balance: '0.00', archivedAt: null };
}

function founder(): FounderSummaryDto {
  return { id: 'founder-1', name: 'Abul Bashar Maruf', mfaEnabled: true };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/subscriptions']}>
          <SubscriptionsPage />
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('SubscriptionsPage', () => {
  it('shows the empty state when no subscriptions exist yet', async () => {
    listSubscriptionsMock.mockResolvedValue(listResponse([]));
    listVendorsMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('No subscriptions yet')).toBeInTheDocument());
  });

  it('lists every subscription with a link to its detail page', async () => {
    listSubscriptionsMock.mockResolvedValue(
      listResponse([subscription(), subscription({ id: 'sub-2', name: 'Figma' })]),
    );
    listVendorsMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('GitHub')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'GitHub' })).toHaveAttribute(
      'href',
      '/subscriptions/sub-1',
    );
    expect(screen.getByText('Figma')).toBeInTheDocument();
  });

  it('shows a Lapsed badge for a subscription whose renewal date has passed', async () => {
    listSubscriptionsMock.mockResolvedValue(
      listResponse([subscription({ nextRenewalDate: '2020-01-01T00:00:00.000Z' })]),
    );
    listVendorsMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Lapsed')).toBeInTheDocument());
  });

  it('registering a subscription refreshes the list', async () => {
    listSubscriptionsMock
      .mockResolvedValueOnce(listResponse([]))
      .mockResolvedValueOnce(listResponse([subscription()]));
    listVendorsMock.mockResolvedValue([vendor()]);
    listAccountsMock.mockResolvedValue([account()]);
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    listFoundersMock.mockResolvedValue([founder()]);
    createSubscriptionMock.mockResolvedValue(subscription());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('No subscriptions yet')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'Register Subscription' })[0]!);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByText('Main Bank')).toBeInTheDocument());

    await user.type(within(dialog).getByLabelText('Name'), 'GitHub');
    await user.selectOptions(within(dialog).getByLabelText('Expense category'), '6200');
    await user.type(within(dialog).getByLabelText('Amount'), '500.00');
    await user.type(within(dialog).getByLabelText('Next renewal date'), '2027-01-01');
    await user.selectOptions(within(dialog).getByLabelText('Paid from'), 'ma1');
    await user.selectOptions(within(dialog).getByLabelText('Owning founder'), 'founder-1');
    await user.click(within(dialog).getByRole('button', { name: 'Register Subscription' }));

    await waitFor(() =>
      expect(createSubscriptionMock).toHaveBeenCalledWith({
        name: 'GitHub',
        vendorId: null,
        categoryAccountCode: '6200',
        amount: '500.00',
        cycle: 'MONTHLY',
        nextRenewalDate: '2027-01-01',
        moneyAccountId: 'ma1',
        owningFounderId: 'founder-1',
      }),
    );
    await waitFor(() => expect(screen.getByText('GitHub')).toBeInTheDocument());
  });
});

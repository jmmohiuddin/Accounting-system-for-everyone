import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { SubscriptionWithRenewalsDto, VendorDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { SubscriptionDetailPage } from './subscription-detail-page.js';

const { getSubscriptionMock, archiveSubscriptionMock, markRenewedMock, getVendorMock } = vi.hoisted(
  () => ({
    getSubscriptionMock: vi.fn(),
    archiveSubscriptionMock: vi.fn(),
    markRenewedMock: vi.fn(),
    getVendorMock: vi.fn(),
  }),
);
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    subscriptionsApi: {
      getSubscription: getSubscriptionMock,
      archiveSubscription: archiveSubscriptionMock,
      markRenewed: markRenewedMock,
    },
    vendorDueApi: { getVendor: getVendorMock },
    moneyAccountsApi: { listMoneyAccounts: vi.fn().mockResolvedValue([]) },
  };
});

function subscription(
  overrides: Partial<SubscriptionWithRenewalsDto> = {},
): SubscriptionWithRenewalsDto {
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
    renewals: [],
    ...overrides,
  };
}

function vendor(): VendorDto {
  return {
    id: 'vendor-1',
    name: 'Acme Cloud',
    contactInfo: null,
    companyName: null,
    phone: null,
    email: null,
    address: null,
    logoUrl: null,
    notes: null,
    paymentTermDays: 15,
    creditLimit: null,
    archivedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/subscriptions/sub-1']}>
          <Routes>
            <Route path="/subscriptions/:id" element={<SubscriptionDetailPage />} />
          </Routes>
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('SubscriptionDetailPage', () => {
  it('shows the registered amount, cycle, and next renewal date', async () => {
    getSubscriptionMock.mockResolvedValue(subscription());
    renderPage();

    await waitFor(() => expect(screen.getByText('GitHub')).toBeInTheDocument());
    expect(screen.getByText(/Monthly/)).toBeInTheDocument();
    expect(screen.getAllByText('৳ 500.00').length).toBeGreaterThanOrEqual(1);
  });

  it('shows the linked vendor name when one is set', async () => {
    getSubscriptionMock.mockResolvedValue(subscription({ vendorId: 'vendor-1' }));
    getVendorMock.mockResolvedValue(vendor());
    renderPage();

    await waitFor(() => expect(screen.getByText(/Acme Cloud/)).toBeInTheDocument());
  });

  it('shows "no renewals" when the history is empty', async () => {
    getSubscriptionMock.mockResolvedValue(subscription());
    renderPage();

    await waitFor(() => expect(screen.getByText('No renewals recorded yet.')).toBeInTheDocument());
  });

  it('lists renewal history with a link to each journal entry', async () => {
    getSubscriptionMock.mockResolvedValue(
      subscription({
        renewals: [
          {
            id: 'renewal-1',
            amount: '500.00',
            renewalDate: '2026-08-01T00:00:00.000Z',
            journalEntryId: 'entry-1',
            createdByFounderId: 'founder-1',
            createdAt: '2026-08-01T00:00:00.000Z',
          },
        ],
      }),
    );
    renderPage();

    await waitFor(() => expect(screen.getByText('View entry')).toBeInTheDocument());
    expect(screen.getByText('View entry').closest('a')).toHaveAttribute('href', '/journal/entry-1');
  });

  it('marking as renewed submits blank overrides as undefined', async () => {
    getSubscriptionMock.mockResolvedValue(subscription());
    markRenewedMock.mockResolvedValue(
      subscription({ nextRenewalDate: '2027-02-01T00:00:00.000Z' }),
    );
    const user = userEvent.setup();
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Mark as Renewed' })).toBeInTheDocument(),
    );
    await user.click(screen.getByRole('button', { name: 'Mark as Renewed' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Mark as Renewed' }));

    await waitFor(() =>
      expect(markRenewedMock).toHaveBeenCalledWith('sub-1', {
        amount: undefined,
        moneyAccountId: undefined,
        entryDate: undefined,
      }),
    );
  });

  it('does not offer Mark as Renewed once the subscription is archived', async () => {
    getSubscriptionMock.mockResolvedValue(subscription({ archivedAt: '2026-08-01T00:00:00.000Z' }));
    renderPage();

    await waitFor(() => expect(screen.getByText('Archived')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Mark as Renewed' })).not.toBeInTheDocument();
  });

  it('archiving calls the API and confirms', async () => {
    getSubscriptionMock.mockResolvedValue(subscription());
    archiveSubscriptionMock.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Archive' })).toBeInTheDocument(),
    );
    await user.click(screen.getByRole('button', { name: 'Archive' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Archive subscription' }));

    await waitFor(() => expect(archiveSubscriptionMock).toHaveBeenCalledWith('sub-1'));
  });
});

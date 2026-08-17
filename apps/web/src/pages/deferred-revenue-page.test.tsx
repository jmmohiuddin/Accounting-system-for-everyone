import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeferredRevenueItemDto } from '@/api/endpoints/adjustments.js';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { DeferredRevenuePage } from './deferred-revenue-page.js';

const {
  listDeferredRevenueItemsMock,
  listScheduleMock,
  createDeferredRevenueItemMock,
  listClientsMock,
  listAccountsMock,
  listMoneyAccountsMock,
} = vi.hoisted(() => ({
  listDeferredRevenueItemsMock: vi.fn(),
  listScheduleMock: vi.fn(),
  createDeferredRevenueItemMock: vi.fn(),
  listClientsMock: vi.fn(),
  listAccountsMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
}));

vi.mock('@/api/endpoints/adjustments.js', () => ({
  listDeferredRevenueItems: listDeferredRevenueItemsMock,
  listSchedule: listScheduleMock,
  createDeferredRevenueItem: createDeferredRevenueItemMock,
}));

vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    accountsApi: { listAccounts: listAccountsMock },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    clientDueApi: { listClients: listClientsMock },
  };
});

function item(overrides: Partial<DeferredRevenueItemDto> = {}): DeferredRevenueItemDto {
  return {
    id: 'item-1',
    description: 'A year of retainer, paid up front',
    totalAmount: '240000.00',
    coverageStart: '2026-08-01T00:00:00.000Z',
    coverageEnd: '2027-07-31T00:00:00.000Z',
    periodCount: 12,
    deferredAccountId: 'acc-unearned',
    revenueAccountId: 'acc-rev',
    clientId: 'client-1',
    sourceJournalEntryId: 'je-1',
    createdByFounderId: 'founder-1',
    archivedAt: null,
    createdAt: '2026-08-01T00:00:00.000Z',
    ...overrides,
  };
}

function renderPage(mode: 'SIMPLE' | 'ACCOUNTING' = 'ACCOUNTING') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/deferred-revenue']}>
        <ModeProvider initialMode={mode}>
          <DeferredRevenuePage />
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  listAccountsMock.mockResolvedValue([]);
  listMoneyAccountsMock.mockResolvedValue([]);
  listClientsMock.mockResolvedValue([{ id: 'client-1', name: 'Rahim Traders', archivedAt: null }]);
  listDeferredRevenueItemsMock.mockResolvedValue([item()]);
  listScheduleMock.mockResolvedValue([]);
});

describe('DeferredRevenuePage', () => {
  it('names the client the money came from, resolved from the client list', async () => {
    // The API returns a `clientId`, not a name. Showing the raw id would be
    // a foreign key on a business screen; showing "—" would lose a fact the
    // app already has.
    renderPage();
    await waitFor(() => expect(screen.getByText('Rahim Traders')).toBeInTheDocument());
    expect(screen.getByText('৳ 2,40,000.00')).toBeInTheDocument();
  });

  it('filters server-side by client rather than narrowing the list in the browser', async () => {
    // The endpoint takes `clientId`, so the filter belongs there. Filtering
    // an already-fetched page in the client would silently show a partial
    // answer as if it were the whole one.
    renderPage();
    await screen.findAllByRole('option', { name: 'Rahim Traders' });

    await userEvent.selectOptions(screen.getByLabelText('Client'), 'client-1');

    await waitFor(() =>
      expect(listDeferredRevenueItemsMock).toHaveBeenCalledWith({ clientId: 'client-1' }),
    );
  });

  it('says the empty list is empty *for this client* when a filter is on', async () => {
    // §11.3: an empty state that reads "nothing received in advance yet"
    // while a filter is applied tells the user something false about their
    // books rather than about their filter.
    listDeferredRevenueItemsMock.mockResolvedValue([]);
    renderPage();
    await screen.findAllByRole('option', { name: 'Rahim Traders' });
    await userEvent.selectOptions(screen.getByLabelText('Client'), 'client-1');

    await waitFor(() => expect(screen.getByText('Nothing for this client')).toBeInTheDocument());
  });

  it('F-05: the client field says it is optional, because nothing else on the form is', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByLabelText('Client (optional)')).toBeInTheDocument());
  });

  it('V-01: refuses in Simple mode rather than leaking the schedule’s own status words', async () => {
    const { container } = renderPage('SIMPLE');

    expect(await screen.findByText('This one is written for bookkeepers')).toBeInTheDocument();
    const violations = findTier1Violations(container);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});

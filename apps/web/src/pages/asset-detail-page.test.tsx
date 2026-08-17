import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { AssetDto, MoneyAccountDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { AssetDetailPage } from './asset-detail-page.js';

const {
  getAssetMock,
  updateAssetMock,
  archiveAssetMock,
  disposeAssetMock,
  listTagsMock,
  listTagsForEntityMock,
  listMoneyAccountsMock,
} = vi.hoisted(() => ({
  getAssetMock: vi.fn(),
  updateAssetMock: vi.fn(),
  archiveAssetMock: vi.fn(),
  disposeAssetMock: vi.fn(),
  listTagsMock: vi.fn(),
  listTagsForEntityMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    assetRegisterApi: {
      getAsset: getAssetMock,
      updateAsset: updateAssetMock,
      archiveAsset: archiveAssetMock,
      disposeAsset: disposeAssetMock,
    },
    tagsApi: { listTags: listTagsMock, listTagsForEntity: listTagsForEntityMock },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
  };
});

function asset(overrides: Partial<AssetDto> = {}): AssetDto {
  return {
    id: 'asset-1',
    name: 'MacBook Pro',
    category: 'ELECTRONICS',
    status: 'IN_USE',
    purchaseDate: '2026-07-01T00:00:00.000Z',
    cost: '150000.00',
    notes: null,
    acquisitionJournalEntryId: 'entry-1',
    createdByFounderId: 'founder-1',
    disposalJournalEntryId: null,
    disposalProceeds: null,
    disposedAt: null,
    disposedByFounderId: null,
    archivedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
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
        <MemoryRouter initialEntries={['/assets/asset-1']}>
          <Routes>
            <Route path="/assets/:id" element={<AssetDetailPage />} />
          </Routes>
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('AssetDetailPage', () => {
  it('shows the cost, category, and status', async () => {
    getAssetMock.mockResolvedValue(asset());
    listTagsMock.mockResolvedValue([]);
    listTagsForEntityMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('MacBook Pro')).toBeInTheDocument());
    expect(screen.getByText(/Electronics/)).toBeInTheDocument();
    expect(screen.getByText('৳ 1,50,000.00')).toBeInTheDocument();
    // "In Use" appears twice for an active asset: the status Badge and the
    // status <select>'s own selected option.
    expect(screen.getAllByText('In Use').length).toBeGreaterThanOrEqual(1);
  });

  it('links to the acquisition journal entry', async () => {
    getAssetMock.mockResolvedValue(asset());
    listTagsMock.mockResolvedValue([]);
    listTagsForEntityMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('View entry')).toBeInTheDocument());
    expect(screen.getByText('View entry').closest('a')).toHaveAttribute('href', '/journal/entry-1');
  });

  it('does not offer Dispose once the asset is already disposed', async () => {
    getAssetMock.mockResolvedValue(
      asset({
        status: 'DISPOSED',
        disposalJournalEntryId: 'entry-2',
        disposalProceeds: '0.00',
        disposedAt: '2026-07-15T00:00:00.000Z',
        disposedByFounderId: 'founder-1',
      }),
    );
    listTagsMock.mockResolvedValue([]);
    listTagsForEntityMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Disposed')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Dispose' })).not.toBeInTheDocument();
    // Two "View entry" links now: acquisition and disposal.
    expect(screen.getAllByText('View entry')).toHaveLength(2);
  });

  it('changing status calls the API with IN_USE/IDLE only', async () => {
    getAssetMock.mockResolvedValue(asset());
    listTagsMock.mockResolvedValue([]);
    listTagsForEntityMock.mockResolvedValue([]);
    updateAssetMock.mockResolvedValue(asset({ status: 'IDLE' }));
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByLabelText('Status')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Status'), 'IDLE');

    await waitFor(() =>
      expect(updateAssetMock).toHaveBeenCalledWith('asset-1', { status: 'IDLE' }),
    );
  });

  it('disposing at proceeds greater than zero requires and submits a Money Location', async () => {
    getAssetMock.mockResolvedValue(asset());
    listTagsMock.mockResolvedValue([]);
    listTagsForEntityMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    disposeAssetMock.mockResolvedValue(
      asset({ status: 'SOLD', disposalJournalEntryId: 'entry-2', disposalProceeds: '160000.00' }),
    );
    const user = userEvent.setup();
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Dispose' })).toBeInTheDocument(),
    );
    await user.click(screen.getByRole('button', { name: 'Dispose' }));
    await waitFor(() => expect(screen.getByLabelText('Proceeds received')).toBeInTheDocument());

    await user.type(screen.getByLabelText('Proceeds received'), '160000.00');
    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Received into'), 'ma1');
    await user.click(screen.getByRole('button', { name: 'Dispose Asset' }));

    await waitFor(() =>
      expect(disposeAssetMock).toHaveBeenCalledWith('asset-1', {
        disposalProceeds: '160000.00',
        moneyAccountId: 'ma1',
        targetStatus: 'SOLD',
      }),
    );
  });
});

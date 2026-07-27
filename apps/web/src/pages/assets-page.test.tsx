import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { AssetDto, MoneyAccountDto, TagDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { AssetsPage } from './assets-page.js';

const { listAssetsMock, createAssetMock, listTagsMock, listMoneyAccountsMock } = vi.hoisted(() => ({
  listAssetsMock: vi.fn(),
  createAssetMock: vi.fn(),
  listTagsMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    assetRegisterApi: { listAssets: listAssetsMock, createAsset: createAssetMock },
    tagsApi: { listTags: listTagsMock },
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

function tag(): TagDto {
  return { id: 'tag-1', name: 'Office', archivedAt: null };
}

function moneyAccount(): MoneyAccountDto {
  return { id: 'ma1', type: 'BANK', name: 'Main Bank', balance: '0.00', archivedAt: null };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/assets']}>
          <AssetsPage />
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('AssetsPage', () => {
  it('shows the empty state when no assets exist yet', async () => {
    listAssetsMock.mockResolvedValue([]);
    listTagsMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('No assets yet')).toBeInTheDocument());
  });

  it('lists every asset with a link to its detail page', async () => {
    listAssetsMock.mockResolvedValue([asset(), asset({ id: 'asset-2', name: 'Office Chair' })]);
    listTagsMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('MacBook Pro')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'MacBook Pro' })).toHaveAttribute(
      'href',
      '/assets/asset-1',
    );
    expect(screen.getByText('Office Chair')).toBeInTheDocument();
  });

  it('shows the Disposed status badge for a disposed asset', async () => {
    listAssetsMock.mockResolvedValue([asset({ status: 'DISPOSED' })]);
    listTagsMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Disposed')).toBeInTheDocument());
  });

  it('acquiring an asset refreshes the list', async () => {
    listAssetsMock.mockResolvedValueOnce([]).mockResolvedValueOnce([asset()]);
    listTagsMock.mockResolvedValue([tag()]);
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    createAssetMock.mockResolvedValue(asset());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('No assets yet')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'Acquire Asset' })[0]!);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByText('Main Bank')).toBeInTheDocument());

    await user.type(within(dialog).getByLabelText('Name'), 'MacBook Pro');
    await user.selectOptions(within(dialog).getByLabelText('Category'), 'ELECTRONICS');
    await user.type(within(dialog).getByLabelText('Cost'), '150000.00');
    await user.selectOptions(within(dialog).getByLabelText('Paid from'), 'ma1');
    await user.click(within(dialog).getByRole('button', { name: 'Acquire Asset' }));

    await waitFor(() =>
      expect(createAssetMock).toHaveBeenCalledWith({
        name: 'MacBook Pro',
        category: 'ELECTRONICS',
        cost: '150000.00',
        moneyAccountId: 'ma1',
        notes: undefined,
      }),
    );
    await waitFor(() => expect(screen.getByText('MacBook Pro')).toBeInTheDocument());
  });
});

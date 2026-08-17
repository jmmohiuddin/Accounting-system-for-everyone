import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetCategoryDto, AssetDto, MoneyAccountDto, TagDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { AssetsPage } from './assets-page.js';

const {
  listAssetsMock,
  createAssetMock,
  listAssetCategoriesMock,
  listTagsMock,
  listMoneyAccountsMock,
} = vi.hoisted(() => ({
  listAssetsMock: vi.fn(),
  createAssetMock: vi.fn(),
  listAssetCategoriesMock: vi.fn(),
  listTagsMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    assetRegisterApi: {
      listAssets: listAssetsMock,
      createAsset: createAssetMock,
      listAssetCategories: listAssetCategoriesMock,
    },
    tagsApi: { listTags: listTagsMock },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
  };
});

const ELECTRONICS: AssetCategoryDto = {
  id: 'cat-electronics',
  name: 'ELECTRONICS',
  assetClass: 'TANGIBLE',
  defaultUsefulLifeMonths: 36,
  defaultDepreciationMethod: 'STRAIGHT_LINE',
  archivedAt: null,
};

function asset(overrides: Partial<AssetDto> = {}): AssetDto {
  return {
    id: 'asset-1',
    assetNumber: 'FA-0001',
    name: 'MacBook Pro',
    description: null,
    assetClass: 'TANGIBLE',
    categoryId: ELECTRONICS.id,
    categoryName: 'ELECTRONICS',
    status: 'ACTIVE',
    inUse: true,
    purchaseDate: '2026-07-01T00:00:00.000Z',
    inServiceDate: '2026-07-01T00:00:00.000Z',
    cost: '150000.00',
    salvageValue: '0.00',
    usefulLifeMonths: 36,
    legalLifeMonths: null,
    depreciationMethod: 'STRAIGHT_LINE',
    totalExpectedUnits: null,
    assetAccountId: 'acc-1500',
    accumulatedAccountId: 'acc-1550',
    expenseAccountId: 'acc-6700',
    notes: null,
    acquisitionJournalEntryId: 'entry-1',
    createdByFounderId: 'founder-1',
    disposalJournalEntryId: null,
    disposalProceeds: null,
    disposalDate: null,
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
  // Call history only — `vi.clearAllMocks` leaves each mock's resolved
  // value in place, which is what every test here sets up. Without it a
  // later test can see a call an earlier one made.
  beforeEach(() => vi.clearAllMocks());

  /** The status FILTER renders every status as an <option>, so a bare
   * `getByText('Disposed')` matches the dropdown rather than the row. Every
   * status assertion is scoped to the table for that reason. */
  function statusCell(label: string) {
    return within(screen.getByRole('table')).getAllByText(label);
  }

  it('shows the empty state when no assets exist yet', async () => {
    listAssetsMock.mockResolvedValue([]);
    listTagsMock.mockResolvedValue([]);
    listAssetCategoriesMock.mockResolvedValue([ELECTRONICS]);
    renderPage();

    await waitFor(() => expect(screen.getByText('No assets yet')).toBeInTheDocument());
  });

  it('lists every asset with a link to its detail page', async () => {
    listAssetsMock.mockResolvedValue([asset(), asset({ id: 'asset-2', name: 'Office Chair' })]);
    listTagsMock.mockResolvedValue([]);
    listAssetCategoriesMock.mockResolvedValue([ELECTRONICS]);
    renderPage();

    await waitFor(() => expect(screen.getByText('MacBook Pro')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'MacBook Pro' })).toHaveAttribute(
      'href',
      '/assets/asset-1',
    );
    expect(screen.getByText('Office Chair')).toBeInTheDocument();
    // The human-readable number an accountant refers to the asset by.
    expect(screen.getAllByText('FA-0001').length).toBeGreaterThan(0);
  });

  it('shows the Disposed status badge for a disposed asset', async () => {
    listAssetsMock.mockResolvedValue([asset({ status: 'DISPOSED' })]);
    listTagsMock.mockResolvedValue([]);
    listAssetCategoriesMock.mockResolvedValue([ELECTRONICS]);
    renderPage();

    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
    expect(statusCell('Disposed')).toHaveLength(1);
  });

  it('an asset that has finished depreciating reads as fully written off, not as disposed', async () => {
    // The distinction the old four-value status could not make: still
    // owned, still on the shelf, nothing left to write off.
    listAssetsMock.mockResolvedValue([asset({ status: 'FULLY_DEPRECIATED' })]);
    listTagsMock.mockResolvedValue([]);
    listAssetCategoriesMock.mockResolvedValue([ELECTRONICS]);
    renderPage();

    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
    expect(statusCell('Fully written off')).toHaveLength(1);
    expect(within(screen.getByRole('table')).queryByText('Disposed')).not.toBeInTheDocument();
  });

  it('marks an idle asset without changing its accounting status', async () => {
    listAssetsMock.mockResolvedValue([asset({ inUse: false })]);
    listTagsMock.mockResolvedValue([]);
    listAssetCategoriesMock.mockResolvedValue([ELECTRONICS]);
    renderPage();

    await waitFor(() => expect(screen.getByText('(not in use)')).toBeInTheDocument());
    // Still ACTIVE — an idle asset keeps depreciating, which is exactly
    // why the operational fact and the accounting one stopped sharing a
    // column.
    expect(statusCell('Active')).toHaveLength(1);
  });

  it('acquiring an asset refreshes the list', async () => {
    listAssetsMock.mockResolvedValueOnce([]).mockResolvedValueOnce([asset()]);
    listTagsMock.mockResolvedValue([tag()]);
    listAssetCategoriesMock.mockResolvedValue([ELECTRONICS]);
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    createAssetMock.mockResolvedValue(asset());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('No assets yet')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'Acquire Asset' })[0]!);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByText('Main Bank')).toBeInTheDocument());

    await user.type(within(dialog).getByLabelText('Name'), 'MacBook Pro');
    await user.selectOptions(within(dialog).getByLabelText('Category'), ELECTRONICS.id);
    await user.type(within(dialog).getByLabelText('Cost'), '150000.00');
    await user.selectOptions(within(dialog).getByLabelText('Paid from'), 'ma1');
    await user.click(within(dialog).getByRole('button', { name: 'Acquire Asset' }));

    await waitFor(() =>
      expect(createAssetMock).toHaveBeenCalledWith({
        name: 'MacBook Pro',
        description: undefined,
        categoryId: ELECTRONICS.id,
        cost: '150000.00',
        salvageValue: '0.00',
        // FR-112: picking the category filled these in from ITS defaults,
        // and they are sent explicitly rather than left for the server to
        // default — a blank field with a hidden server-side default is a
        // field whose consequence the founder cannot see.
        usefulLifeMonths: 36,
        legalLifeMonths: undefined,
        depreciationMethod: 'STRAIGHT_LINE',
        totalExpectedUnits: undefined,
        purchaseDate: undefined,
        inServiceDate: undefined,
        moneyAccountId: 'ma1',
        notes: undefined,
      }),
    );
    await waitFor(() => expect(screen.getByText('MacBook Pro')).toBeInTheDocument());
  });

  it('choosing an INTANGIBLE category reveals the legal-life field', async () => {
    const patent: AssetCategoryDto = {
      id: 'cat-patent',
      name: 'PATENT',
      assetClass: 'INTANGIBLE',
      defaultUsefulLifeMonths: 240,
      defaultDepreciationMethod: 'STRAIGHT_LINE',
      archivedAt: null,
    };
    listAssetsMock.mockResolvedValue([]);
    listTagsMock.mockResolvedValue([]);
    listAssetCategoriesMock.mockResolvedValue([ELECTRONICS, patent]);
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('No assets yet')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'Acquire Asset' })[0]!);
    const dialog = await screen.findByRole('dialog');

    // A tangible asset has no legal life, and a field for one would be a
    // way to record something that cannot be true.
    expect(within(dialog).queryByLabelText('Legal life (months)')).not.toBeInTheDocument();

    await user.selectOptions(within(dialog).getByLabelText('Category'), patent.id);

    expect(within(dialog).getByLabelText('Legal life (months)')).toBeInTheDocument();
    // And the useful life came from the patent category's own default.
    expect(within(dialog).getByLabelText('Useful life (months)')).toHaveValue('240');
  });
});

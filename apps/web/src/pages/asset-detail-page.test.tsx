import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AssetDto,
  AssetScheduleDto,
  DepreciationScheduleRowDto,
  DisposalPreviewDto,
  MoneyAccountDto,
} from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { ModeProvider } from '@/mode';
import { AssetDetailPage } from './asset-detail-page.js';

const {
  getAssetMock,
  updateAssetMock,
  archiveAssetMock,
  disposeAssetMock,
  getDepreciationScheduleMock,
  previewDisposalMock,
  listTagsMock,
  listTagsForEntityMock,
  listMoneyAccountsMock,
} = vi.hoisted(() => ({
  getAssetMock: vi.fn(),
  updateAssetMock: vi.fn(),
  archiveAssetMock: vi.fn(),
  disposeAssetMock: vi.fn(),
  getDepreciationScheduleMock: vi.fn(),
  previewDisposalMock: vi.fn(),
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
      getDepreciationSchedule: getDepreciationScheduleMock,
      previewDisposal: previewDisposalMock,
    },
    tagsApi: { listTags: listTagsMock, listTagsForEntity: listTagsForEntityMock },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
  };
});

function asset(overrides: Partial<AssetDto> = {}): AssetDto {
  return {
    id: 'asset-1',
    assetNumber: 'FA-0001',
    name: 'MacBook Pro',
    description: null,
    assetClass: 'TANGIBLE',
    categoryId: 'cat-electronics',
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

function scheduleRow(
  overrides: Partial<DepreciationScheduleRowDto> = {},
): DepreciationScheduleRowDto {
  return {
    id: 'row-1',
    periodNumber: 1,
    periodStart: '2026-07-01T00:00:00.000Z',
    periodEnd: '2026-07-31T00:00:00.000Z',
    openingBookValue: '150000.00',
    depreciationAmount: '4166.66',
    accumulatedDepreciation: '4166.66',
    closingBookValue: '145833.34',
    unitsThisPeriod: null,
    governingLife: 'USEFUL',
    status: 'SCHEDULED',
    journalEntryId: null,
    postedAt: null,
    ...overrides,
  };
}

function schedule(overrides: Partial<AssetScheduleDto> = {}): AssetScheduleDto {
  return {
    asset: asset(),
    schedule: [scheduleRow()],
    term: {
      months: 36,
      governedBy: 'USEFUL',
      usefulLifeMonths: 36,
      legalLifeMonths: null,
      explanation: 'Depreciated over 36 months (3 years), its expected useful life.',
    },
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
      <ModeProvider initialMode="ACCOUNTING">
        <NotificationProvider>
          <MemoryRouter initialEntries={['/assets/asset-1']}>
            <Routes>
              <Route path="/assets/:id" element={<AssetDetailPage />} />
            </Routes>
          </MemoryRouter>
        </NotificationProvider>
      </ModeProvider>
    </QueryClientProvider>,
  );
}

describe('AssetDetailPage', () => {
  // Call history only — `vi.clearAllMocks` leaves each mock's resolved
  // value in place, which is what every test here sets up. Without it the
  // FR-115 preview test below sees the disposal the previous test made.
  beforeEach(() => vi.clearAllMocks());

  it('shows the number, cost, category and status', async () => {
    getAssetMock.mockResolvedValue(asset());
    getDepreciationScheduleMock.mockResolvedValue(schedule());
    listTagsMock.mockResolvedValue([]);
    listTagsForEntityMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('MacBook Pro')).toBeInTheDocument());
    expect(screen.getByText('FA-0001')).toBeInTheDocument();
    expect(screen.getByText(/ELECTRONICS/)).toBeInTheDocument();
    // Twice: as Cost, and as "Worth on the books" — nothing has posted, so
    // book value IS cost, and that is the honest figure rather than a
    // coincidence to be asserted away.
    expect(screen.getAllByText('৳ 1,50,000.00')).toHaveLength(2);
    expect(screen.getByText('Active')).toBeInTheDocument();
  });

  it('links to the acquisition journal entry', async () => {
    getAssetMock.mockResolvedValue(asset());
    getDepreciationScheduleMock.mockResolvedValue(schedule());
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
        disposalDate: '2026-07-15T00:00:00.000Z',
        disposedAt: '2026-07-15T00:00:00.000Z',
        disposedByFounderId: 'founder-1',
      }),
    );
    getDepreciationScheduleMock.mockResolvedValue(schedule({ schedule: [] }));
    listTagsMock.mockResolvedValue([]);
    listTagsForEntityMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Disposed')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Dispose' })).not.toBeInTheDocument();
    // Two "View entry" links now: acquisition and disposal.
    expect(screen.getAllByText('View entry')).toHaveLength(2);
  });

  /**
   * The old test here was "changing status calls the API with IN_USE/IDLE
   * only". That control is gone: the accounting STATUS is a statement about
   * the ledger and is never set by hand. What replaced it is the
   * operational in-use flag — a different fact, in a different column, and
   * the whole point of the M12 status change.
   */
  it('the in-use toggle sends `inUse`, and never a status', async () => {
    getAssetMock.mockResolvedValue(asset());
    getDepreciationScheduleMock.mockResolvedValue(schedule());
    listTagsMock.mockResolvedValue([]);
    listTagsForEntityMock.mockResolvedValue([]);
    updateAssetMock.mockResolvedValue(asset({ inUse: false }));
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByLabelText('Currently in use')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Currently in use'), 'no');

    await waitFor(() => expect(updateAssetMock).toHaveBeenCalledWith('asset-1', { inUse: false }));
  });

  it('shows what has actually POSTED, not what the plan predicts', async () => {
    // The distinction that matters most on this page. The plan has three
    // periods; only the first two have posted. Book value must reflect the
    // LEDGER, so 150,000.00 − 8,333.32, not the plan's month-three figure.
    getAssetMock.mockResolvedValue(asset());
    getDepreciationScheduleMock.mockResolvedValue(
      schedule({
        schedule: [
          scheduleRow({ id: 'row-1', periodNumber: 1, status: 'POSTED', journalEntryId: 'je-1' }),
          scheduleRow({
            id: 'row-2',
            periodNumber: 2,
            status: 'POSTED',
            journalEntryId: 'je-2',
            accumulatedDepreciation: '8333.32',
            closingBookValue: '141666.68',
          }),
          scheduleRow({
            id: 'row-3',
            periodNumber: 3,
            accumulatedDepreciation: '12499.98',
            closingBookValue: '137500.02',
          }),
        ],
      }),
    );
    listTagsMock.mockResolvedValue([]);
    listTagsForEntityMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Written off so far')).toBeInTheDocument());
    expect(screen.getByText('৳ 8,333.32')).toBeInTheDocument();
    expect(screen.getByText('৳ 1,41,666.68')).toBeInTheDocument();
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
  });

  it('states which life governs (FR-121)', async () => {
    getAssetMock.mockResolvedValue(asset());
    getDepreciationScheduleMock.mockResolvedValue(schedule());
    listTagsMock.mockResolvedValue([]);
    listTagsForEntityMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByText('Depreciated over 36 months (3 years), its expected useful life.'),
      ).toBeInTheDocument(),
    );
  });

  it('disposing at proceeds greater than zero requires and submits a Money Location', async () => {
    getAssetMock.mockResolvedValue(asset());
    getDepreciationScheduleMock.mockResolvedValue(schedule());
    listTagsMock.mockResolvedValue([]);
    listTagsForEntityMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    previewDisposalMock.mockResolvedValue({
      assetId: 'asset-1',
      cost: '150000.00',
      accumulatedDepreciation: '0.00',
      netBookValue: '150000.00',
      proceeds: '160000.00',
      gainLoss: '10000.00',
      outcome: 'GAIN',
      lines: [],
      reasoning: ['You paid 150000.00 for it.'],
    } satisfies DisposalPreviewDto);
    disposeAssetMock.mockResolvedValue(
      asset({
        status: 'DISPOSED',
        disposalJournalEntryId: 'entry-2',
        disposalProceeds: '160000.00',
      }),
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
      // No `targetStatus`: the accounting status has one terminal value now,
      // and whether this was a sale is stated by the proceeds.
      expect(disposeAssetMock).toHaveBeenCalledWith('asset-1', {
        disposalProceeds: '160000.00',
        moneyAccountId: 'ma1',
      }),
    );
  });

  it('FR-115: the gain and the reasoning behind it appear before anything is committed', async () => {
    getAssetMock.mockResolvedValue(asset());
    getDepreciationScheduleMock.mockResolvedValue(schedule());
    listTagsMock.mockResolvedValue([]);
    listTagsForEntityMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    previewDisposalMock.mockResolvedValue({
      assetId: 'asset-1',
      cost: '150000.00',
      accumulatedDepreciation: '50000.00',
      netBookValue: '100000.00',
      proceeds: '120000.00',
      gainLoss: '20000.00',
      outcome: 'GAIN',
      lines: [],
      reasoning: [
        'You paid 150000.00 for it.',
        '50000.00 of that has already been written off as depreciation.',
        'So on the books it is worth 100000.00 today.',
      ],
    } satisfies DisposalPreviewDto);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Dispose' })).toBeInTheDocument(),
    );
    await user.click(screen.getByRole('button', { name: 'Dispose' }));
    await user.type(await screen.findByLabelText('Proceeds received'), '120000.00');

    // The figure AND the derivation, from the server, before the founder
    // agrees to anything — and measured against BOOK VALUE, which is the
    // whole of AUD-07.
    await waitFor(() => expect(screen.getByText(/Gain of/)).toBeInTheDocument());
    expect(
      screen.getByText('50000.00 of that has already been written off as depreciation.'),
    ).toBeInTheDocument();
    // Nothing has been committed.
    expect(disposeAssetMock).not.toHaveBeenCalled();
  });
});

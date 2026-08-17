import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type {
  ClientDueReportDto,
  DashboardDto,
  NeedsAttentionDto,
  PaginatedResponseDto,
  ProfitAndLossDto,
  SubscriptionListResponseDto,
  TimelineEntryDto,
  VendorDueReportDto,
} from '@nfos/shared';
import { makeDashboard, makeMoneySnapshot, makeRunway } from '@/test/dashboard-fixture.js';
import { DashboardPage } from './dashboard-page.js';

const {
  getDashboardMock,
  getNeedsAttentionMock,
  getTimelineMock,
  getClientDueReportMock,
  getVendorDueReportMock,
  getProfitAndLossMock,
  listSubscriptionsMock,
} = vi.hoisted(() => ({
  getDashboardMock: vi.fn(),
  getNeedsAttentionMock: vi.fn(),
  getTimelineMock: vi.fn(),
  getClientDueReportMock: vi.fn(),
  getVendorDueReportMock: vi.fn(),
  getProfitAndLossMock: vi.fn(),
  listSubscriptionsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    dashboardApi: {
      getDashboard: getDashboardMock,
      getNeedsAttention: getNeedsAttentionMock,
    },
    timelineApi: { getTimeline: getTimelineMock },
    clientDueApi: { getClientDueReport: getClientDueReportMock },
    vendorDueApi: { getVendorDueReport: getVendorDueReportMock },
    reportsApi: { getProfitAndLoss: getProfitAndLossMock },
    subscriptionsApi: { listSubscriptions: listSubscriptionsMock },
  };
});

function profitAndLoss(): ProfitAndLossDto {
  return {
    startDate: '2026-07-01T00:00:00.000Z',
    endDate: '2026-07-28T23:59:59.999Z',
    revenueLines: [],
    totalRevenue: '0.00',
    expenseLines: [],
    totalExpense: '0.00',
    operatingProfit: '0.00',
    otherIncomeLines: [],
    totalOtherIncome: '0.00',
    otherExpenseLines: [],
    totalOtherExpense: '0.00',
    netProfit: '0.00',
  };
}

function clientDueReport(): ClientDueReportDto {
  return {
    companyTotalDue: '0.00',
    overdueTotal: '0.00',
    aging: [
      { label: 'CURRENT', amount: '0.00' },
      { label: '1-30', amount: '0.00' },
      { label: '31-60', amount: '0.00' },
      { label: '61-90', amount: '0.00' },
      { label: '90+', amount: '0.00' },
    ],
    clients: [],
  };
}

function vendorDueReport(): VendorDueReportDto {
  return {
    companyTotalDue: '0.00',
    overdueTotal: '0.00',
    aging: [
      { label: 'CURRENT', amount: '0.00' },
      { label: '1-30', amount: '0.00' },
      { label: '31-60', amount: '0.00' },
      { label: '61-90', amount: '0.00' },
      { label: '90+', amount: '0.00' },
    ],
    vendors: [],
  };
}

function dashboard(): DashboardDto {
  return makeDashboard({
    runway: makeRunway({ avgMonthlyExpense: '0.00', runwayMonths: null }),
  });
}

function timelinePage(items: TimelineEntryDto[] = []): PaginatedResponseDto<TimelineEntryDto> {
  return { items, nextCursor: null };
}

function subscriptionsResponse(): SubscriptionListResponseDto {
  return { items: [], reminderWindowDays: 14 };
}

function needsAttention(items: NeedsAttentionDto['items'] = []): NeedsAttentionDto {
  return { checkedAt: '2026-08-17T10:00:00.000Z', items };
}

function renderPage(
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('DashboardPage', () => {
  it('renders both sections once both reads succeed', async () => {
    getDashboardMock.mockResolvedValue(dashboard());
    getNeedsAttentionMock.mockResolvedValue(needsAttention());
    getClientDueReportMock.mockResolvedValue(clientDueReport());
    getVendorDueReportMock.mockResolvedValue(vendorDueReport());
    getProfitAndLossMock.mockResolvedValue(profitAndLoss());
    listSubscriptionsMock.mockResolvedValue(subscriptionsResponse());
    getTimelineMock.mockResolvedValue(
      timelinePage([
        {
          id: 'e1',
          referenceNumber: 'JE-2026-000001',
          entryType: 'CAPITAL_CONTRIBUTION',
          date: '2026-01-01T00:00:00.000Z',
          description: 'Capital invested',
          amount: '150000.00',
          founderId: 'f1',
          reversalOfEntryId: null,
        },
      ]),
    );

    renderPage();

    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    expect(screen.getByText('Abul Bashar Maruf')).toBeInTheDocument();
    expect(screen.getByText('Not enough history yet')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Capital invested')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText('Vendor Due')).toBeInTheDocument());
  });

  it('the two sections load and fail independently', async () => {
    getDashboardMock.mockResolvedValue(dashboard());
    getNeedsAttentionMock.mockResolvedValue(needsAttention());
    getClientDueReportMock.mockResolvedValue(clientDueReport());
    getVendorDueReportMock.mockResolvedValue(vendorDueReport());
    getProfitAndLossMock.mockResolvedValue(profitAndLoss());
    listSubscriptionsMock.mockResolvedValue(subscriptionsResponse());
    getTimelineMock.mockRejectedValue(new Error('boom'));

    renderPage();

    // Money snapshot succeeds even though timeline fails.
    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText("Couldn't load this")).toBeInTheDocument());
  });

  it('renders empty states when there is genuinely no data yet', async () => {
    getDashboardMock.mockResolvedValue(
      makeDashboard({
        moneySnapshot: makeMoneySnapshot({
          moneyLocations: [],
          totalLiquid: '0.00',
          totalAssets: '0.00',
          totalLiabilities: '0.00',
          totalEquity: '0.00',
          totalNetWorth: '0.00',
        }),
        founderEquity: [],
        runway: makeRunway({
          liquidBalance: '0.00',
          avgMonthlyExpense: '0.00',
          runwayMonths: null,
        }),
      }) satisfies DashboardDto,
    );
    getNeedsAttentionMock.mockResolvedValue(needsAttention());
    getClientDueReportMock.mockResolvedValue(clientDueReport());
    getVendorDueReportMock.mockResolvedValue(vendorDueReport());
    getProfitAndLossMock.mockResolvedValue(profitAndLoss());
    getTimelineMock.mockResolvedValue(timelinePage([]));
    listSubscriptionsMock.mockResolvedValue(subscriptionsResponse());

    renderPage();

    await waitFor(() => expect(screen.getByText('No money accounts yet')).toBeInTheDocument());
    expect(screen.getByText('No founder equity yet')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('No activity yet')).toBeInTheDocument());
  });

  it('puts what needs attention above the figures (FR-176)', async () => {
    // Order is the feature. A founder who has to scroll past their money
    // snapshot to find out their books do not add up has not been told —
    // and the panel is the only thing in this product that volunteers bad
    // news, so it is the one thing that cannot be below the fold.
    getDashboardMock.mockResolvedValue(dashboard());
    getNeedsAttentionMock.mockResolvedValue(
      needsAttention([
        {
          id: 'integrity',
          kind: 'INTEGRITY_CHECK_FAILED',
          severity: 'CRITICAL',
          title: '2 safety checks on your books failed',
          whatToDo: 'Open the checks and read which one failed.',
          actionLabel: 'See what failed',
          actionHref: '/verification',
          count: 2,
          amount: null,
        },
      ]),
    );
    getClientDueReportMock.mockResolvedValue(clientDueReport());
    getVendorDueReportMock.mockResolvedValue(vendorDueReport());
    getProfitAndLossMock.mockResolvedValue(profitAndLoss());
    listSubscriptionsMock.mockResolvedValue(subscriptionsResponse());
    getTimelineMock.mockResolvedValue(timelinePage([]));

    renderPage();

    const attention = await screen.findByText('2 safety checks on your books failed');
    const snapshot = await screen.findByText('Main Bank');
    expect(attention.compareDocumentPosition(snapshot)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('keeps the money figures when the attention read is the one that fails', async () => {
    // The attention read runs every integrity check, so it is both the
    // slowest and the likeliest to break. It must never take the founder's
    // money snapshot down with it.
    getDashboardMock.mockResolvedValue(dashboard());
    getNeedsAttentionMock.mockRejectedValue(new Error('boom'));
    getClientDueReportMock.mockResolvedValue(clientDueReport());
    getVendorDueReportMock.mockResolvedValue(vendorDueReport());
    getProfitAndLossMock.mockResolvedValue(profitAndLoss());
    listSubscriptionsMock.mockResolvedValue(subscriptionsResponse());
    getTimelineMock.mockResolvedValue(timelinePage([]));

    renderPage();

    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText("Couldn't load this")).toBeInTheDocument());
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LearningProvider } from '@/components/learning/learning-context.js';
import { GlossaryPage } from './glossary-page.js';

const { getClientDueReportMock, getMoneySnapshotMock, getRunwayMock, getVendorDueReportMock } =
  vi.hoisted(() => ({
    getClientDueReportMock: vi.fn(),
    getMoneySnapshotMock: vi.fn(),
    getRunwayMock: vi.fn(),
    getVendorDueReportMock: vi.fn(),
  }));

vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    clientDueApi: { getClientDueReport: getClientDueReportMock },
    vendorDueApi: { getVendorDueReport: getVendorDueReportMock },
    financialApi: { getMoneySnapshot: getMoneySnapshotMock, getRunway: getRunwayMock },
  };
});

function renderPage(mode: 'simple' | 'accounting' = 'simple', path = '/glossary') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <LearningProvider mode={mode}>
          <GlossaryPage />
        </LearningProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('GlossaryPage', () => {
  beforeEach(() => {
    getClientDueReportMock.mockResolvedValue({
      companyTotalDue: '182500.00',
      overdueTotal: '4000.00',
      aging: [],
      clients: [],
    });
    getVendorDueReportMock.mockResolvedValue({
      companyTotalDue: '31000.00',
      overdueTotal: '0.00',
      aging: [],
      vendors: [],
    });
    getMoneySnapshotMock.mockResolvedValue({
      moneyLocations: [],
      totalLiquid: '90000.00',
      totalAssets: '250000.00',
      // Every field a glossary figure can read has to be here. A partial
      // fixture is how a new figure key reaches production untested: the
      // formatter is handed `undefined` and the whole page throws, which
      // is what happened when `total-owed` was added.
      totalLiabilities: '40000.00',
      totalEquity: '210000.00',
      totalNetWorth: '210000.00',
      positionTiesOut: true,
    });
    getRunwayMock.mockResolvedValue({
      liquidBalance: '90000.00',
      avgMonthlyExpense: '30000.00',
      runwayMonths: '3',
    });
  });

  it('lists the concepts, grouped, with both names for each (V-02)', async () => {
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Glossary' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Money owed to you', level: 3 })).toBeVisible();
    expect(screen.getByText('Also called: Accounts receivable')).toBeVisible();
  });

  it('keeps the accounting term available in Simple mode — the whole point of V-02', async () => {
    renderPage('simple');

    expect(await screen.findByText('Also called: Trial balance')).toBeVisible();
  });

  it('pairs the other way round in Accounting mode', async () => {
    renderPage('accounting');

    expect(await screen.findByText('In plain words: Money owed to you')).toBeVisible();
  });

  it('searches on the accounting word', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText('Search'), 'receivable');

    expect(screen.getByRole('heading', { name: 'Money owed to you', level: 3 })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Stock', level: 3 })).toBeNull();
  });

  it('searches on a word the product never uses, because the reader might', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText('Search'), 'creditors');

    expect(screen.getByRole('heading', { name: 'Money you owe', level: 3 })).toBeVisible();
  });

  it('offers a way back when nothing matches, not a blank page', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText('Search'), 'xylophone');
    expect(screen.getByText('Nothing matches that word')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Show everything' }));
    expect(screen.getByRole('heading', { name: 'Money owed to you', level: 3 })).toBeVisible();
  });

  it('lands on the tapped concept when arrived at from a term tooltip', async () => {
    renderPage('simple', '/glossary?term=inventory');

    expect(await screen.findByRole('heading', { name: 'Stock', level: 3 })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Money owed to you', level: 3 })).toBeNull();
  });

  it("shows the reader's own figure against the concepts that have one", async () => {
    renderPage();

    // `getAllBy`, because one figure legitimately appears against several
    // concepts — what customers owe you is the reader's own number for
    // "money owed to you", for "customer" and for "sold now, paid later"
    // alike, and each of those is a different question they arrived with.
    expect((await screen.findAllByText('৳ 1,82,500.00'))[0]).toBeVisible();
    expect(screen.getAllByText('৳ 31,000.00')[0]).toBeVisible();
    // Added with this glossary expansion: what you owe, and what a month
    // has been costing you lately. Both are fields the API already sends,
    // so neither is a figure the browser derived (principle A6).
    expect(screen.getAllByText('৳ 40,000.00')[0]).toBeVisible();
    expect(screen.getAllByText('৳ 30,000.00')[0]).toBeVisible();
  });

  it('keeps a dismissed first-run explanation findable here (FR-183)', async () => {
    renderPage('simple', '/glossary?term=depreciation');

    expect(
      await screen.findByText('This cost is spread over the years you will use it'),
    ).toBeVisible();
  });
});

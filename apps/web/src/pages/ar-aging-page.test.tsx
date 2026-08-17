import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { AgingReportDto } from '@/api/endpoints/aging.js';
import { ModeProvider } from '@/mode';
import { ArAgingPage } from './ar-aging-page.js';

const { getArAgingMock, getArAgingDetailMock, useThemeMock } = vi.hoisted(() => ({
  getArAgingMock: vi.fn(),
  getArAgingDetailMock: vi.fn(),
  useThemeMock: vi.fn(),
}));
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});
vi.mock('@/api/endpoints/aging.js', () => ({
  getArAging: getArAgingMock,
  getArAgingDetail: getArAgingDetailMock,
  getApAging: vi.fn(),
  getApAgingDetail: vi.fn(),
}));

function report(overrides: Partial<AgingReportDto> = {}): AgingReportDto {
  return {
    asOf: '2026-09-30T00:00:00.000Z',
    rows: [
      {
        partyId: 'c-1',
        partyName: 'Rafiq Electronics',
        buckets: [
          { label: 'CURRENT', amount: '0.00' },
          { label: '1-30', amount: '0.00' },
          { label: '31-60', amount: '0.00' },
          { label: '61-90', amount: '82500.00' },
          { label: '90+', amount: '0.00' },
        ],
        counts: { CURRENT: 0, '1-30': 0, '31-60': 0, '61-90': 2, '90+': 0 },
        total: '82500.00',
      },
    ],
    columnTotals: [
      { label: 'CURRENT', amount: '0.00' },
      { label: '1-30', amount: '0.00' },
      { label: '31-60', amount: '0.00' },
      { label: '61-90', amount: '82500.00' },
      { label: '90+', amount: '0.00' },
    ],
    grandTotal: '82500.00',
    generatedAt: '2026-10-01T10:00:00.000Z',
    ...overrides,
  };
}

function invoice() {
  return {
    id: 'inv-1',
    clientId: 'c-1',
    dealId: null,
    invoiceNumber: 'INV-2026-000001',
    issueDate: '2026-07-01T00:00:00.000Z',
    dueDate: '2026-07-16T00:00:00.000Z',
    revenueAccountId: 'a-1',
    subtotal: '78571.43',
    vatExempt: false,
    vatExemptReason: null,
    vatAmount: '3928.57',
    createdByFounderId: 'f-1',
    archivedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    totalAmount: '82500.00',
    totalReceived: '0.00',
    outstandingAmount: '82500.00',
    status: 'UNPAID' as const,
    overdue: true,
    paymentPercentage: 0,
  };
}

function renderPage(initialEntry = '/reports/ar-aging?asOf=2026-09-30') {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ModeProvider initialMode="SIMPLE">
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/reports/ar-aging" element={<ArAgingPage />} />
          </Routes>
        </MemoryRouter>
      </ModeProvider>
    </QueryClientProvider>,
  );
}

describe('ArAgingPage (FR-75)', () => {
  /**
   * ── The as-of date is the report, not a preference ────────────────────
   *
   * The same invoice is CURRENT one day and 31-60 two months later. A
   * report that silently means "today" answers a question nobody asked and
   * never says so, which is why the date is sent explicitly, stated in the
   * header in words, and echoed back by the server.
   */
  it('asks the server for the date in the URL and states that date on the report', async () => {
    getArAgingMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(getArAgingMock).toHaveBeenCalledWith('2026-09-30'));
    expect(screen.getByText('As at 30 September 2026')).toBeInTheDocument();
  });

  /** F-07: it defaults to today rather than to nothing, so the page is
   * never showing figures with no date attached. */
  it('defaults to today when no date is in the URL', async () => {
    getArAgingMock.mockResolvedValue(report());
    renderPage('/reports/ar-aging');

    await waitFor(() => expect(getArAgingMock).toHaveBeenCalled());
    const asOf = getArAgingMock.mock.calls[0]![0] as string;
    expect(asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  /**
   * A6: this page renders the server's grid. It does not decide which
   * bucket an invoice falls in and it does not total anything — that logic
   * lives in `due-calculation.ts`, where it is already tested.
   *
   * The fixture's grand total is the server's, and the assertion reads it
   * straight back. If the page ever started summing the row it would still
   * pass here by coincidence — which is why the next test uses figures
   * that deliberately do not add up.
   */
  it('renders the grid the server sent, buckets and totals alike', async () => {
    getArAgingMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText('Rafiq Electronics')).toBeInTheDocument());
    expect(screen.getByText('61–90 days overdue')).toBeInTheDocument();
    expect(screen.getAllByText('৳ 82,500.00').length).toBeGreaterThanOrEqual(2);
  });

  it("shows the server's grand total even when it disagrees with the rows", async () => {
    getArAgingMock.mockResolvedValue(report({ grandTotal: '99999.00' }));
    renderPage();

    // A client that re-added the columns would render ৳ 82,500.00 here and
    // quietly paper over a server bug. Showing the disagreement is the
    // point: the figures on this page are one system's answer, not two.
    await waitFor(() => expect(screen.getByText('৳ 99,999.00')).toBeInTheDocument());
  });

  /**
   * T-07/D3: "Rafiq Electronics, 61–90 days, ৳ 82,500" is an accusation
   * until one click shows which invoices. Every cell with money in it is a
   * real button with an accessible name that says what it would open.
   */
  it('opens the invoices behind a cell when the figure is activated', async () => {
    getArAgingMock.mockResolvedValue(report());
    getArAgingDetailMock.mockResolvedValue([invoice()]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Rafiq Electronics')).toBeInTheDocument());
    await user.click(
      screen.getByRole('button', {
        name: 'Rafiq Electronics, 61–90 days overdue, ৳ 82,500.00, 2 documents',
      }),
    );

    await waitFor(() =>
      expect(getArAgingDetailMock).toHaveBeenCalledWith({
        asOf: '2026-09-30',
        partyId: 'c-1',
        bucket: '61-90',
      }),
    );
    const panel = within(await screen.findByRole('region', { name: /Rafiq Electronics/ }));
    expect(panel.getByText('INV-2026-000001')).toBeInTheDocument();
  });

  /**
   * T-07 applies to a stated zero too, and the page must route that click
   * to the right bucket rather than treating an empty cell as scenery.
   * "Nothing in 61–90 days" is a claim, and it is the claim a reader most
   * wants to check when they were expecting something there.
   */
  it('opens the breakdown of a bucket that reads zero, at the bucket that was clicked', async () => {
    getArAgingMock.mockResolvedValue(report());
    getArAgingDetailMock.mockResolvedValue([]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Rafiq Electronics')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Rafiq Electronics, Not due yet/ }));

    await waitFor(() =>
      expect(getArAgingDetailMock).toHaveBeenCalledWith({
        asOf: '2026-09-30',
        partyId: 'c-1',
        bucket: 'CURRENT',
      }),
    );
  });

  /**
   * The endpoint this page is written against does not exist yet, so this
   * is not a hypothetical branch — it is what the page does today. It says
   * the server could not answer rather than showing an invented zero,
   * which on an aging report would read as "nobody is late".
   */
  it('says nothing rather than showing zeroes when the server cannot answer', async () => {
    getArAgingMock.mockRejectedValue(new Error('offline'));
    renderPage();

    await waitFor(() => expect(screen.getByText("Couldn't load this")).toBeInTheDocument());
    expect(screen.queryByText('৳ 0.00')).not.toBeInTheDocument();
  });

  /** A new date is a new question. Leaving an open breakdown on screen
   * would show invoices measured from a date the reader has moved off. */
  it('closes an open breakdown when the as-of date changes', async () => {
    getArAgingMock.mockResolvedValue(report());
    getArAgingDetailMock.mockResolvedValue([invoice()]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Rafiq Electronics')).toBeInTheDocument());
    await user.click(
      screen.getByRole('button', {
        name: 'Rafiq Electronics, 61–90 days overdue, ৳ 82,500.00, 2 documents',
      }),
    );
    await screen.findByRole('region', { name: /Rafiq Electronics/ });

    const asOfField = screen.getByLabelText('How late as of');
    await user.clear(asOfField);
    await user.type(asOfField, '2026-08-31');

    await waitFor(() =>
      expect(screen.queryByRole('region', { name: /Rafiq Electronics/ })).not.toBeInTheDocument(),
    );
  });

  /** P-03: a report without a generation time is a claim about a moment
   * nobody can identify. */
  it('states when the figures were generated, with a timezone', async () => {
    getArAgingMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(screen.getByText(/Generated 1 October 2026 at 10:00 UTC/)).toBeInTheDocument(),
    );
  });
});

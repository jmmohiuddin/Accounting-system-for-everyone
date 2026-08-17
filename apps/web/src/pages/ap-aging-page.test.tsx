import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { AgingReportDto } from '@/api/endpoints/aging.js';
import { ModeProvider, type Mode } from '@/mode';
import { ApAgingPage } from './ap-aging-page.js';

const { getApAgingMock, getApAgingDetailMock, useThemeMock } = vi.hoisted(() => ({
  getApAgingMock: vi.fn(),
  getApAgingDetailMock: vi.fn(),
  useThemeMock: vi.fn(),
}));
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});
vi.mock('@/api/endpoints/aging.js', () => ({
  getArAging: vi.fn(),
  getArAgingDetail: vi.fn(),
  getApAging: getApAgingMock,
  getApAgingDetail: getApAgingDetailMock,
}));

function report(): AgingReportDto {
  return {
    asOf: '2026-09-30T00:00:00.000Z',
    rows: [
      {
        partyId: 'v-1',
        partyName: 'Acme Supplies',
        buckets: [
          { label: 'CURRENT', amount: '12000.00' },
          { label: '1-30', amount: '0.00' },
          { label: '31-60', amount: '0.00' },
          { label: '61-90', amount: '0.00' },
          { label: '90+', amount: '45000.00' },
        ],
        counts: { CURRENT: 1, '1-30': 0, '31-60': 0, '61-90': 0, '90+': 3 },
        total: '57000.00',
      },
    ],
    columnTotals: [
      { label: 'CURRENT', amount: '12000.00' },
      { label: '1-30', amount: '0.00' },
      { label: '31-60', amount: '0.00' },
      { label: '61-90', amount: '0.00' },
      { label: '90+', amount: '45000.00' },
    ],
    grandTotal: '57000.00',
    generatedAt: '2026-10-01T10:00:00.000Z',
  };
}

function bill() {
  return {
    id: 'bill-1',
    vendorId: 'v-1',
    billNumber: 'BILL-2026-000004',
    vendorReferenceNumber: 'VND-INV-99123',
    billDate: '2026-05-01T00:00:00.000Z',
    dueDate: '2026-05-31T00:00:00.000Z',
    categoryAccountId: 'a-1',
    subtotal: '45000.00',
    createdByFounderId: 'f-1',
    archivedAt: null,
    createdAt: '2026-05-01T00:00:00.000Z',
    totalAmount: '45000.00',
    totalPaid: '0.00',
    outstandingAmount: '45000.00',
    status: 'UNPAID' as const,
    overdue: true,
  };
}

function renderPage(mode: Mode = 'SIMPLE') {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ModeProvider initialMode={mode}>
        <MemoryRouter initialEntries={['/reports/ap-aging?asOf=2026-09-30']}>
          <Routes>
            <Route path="/reports/ap-aging" element={<ApAgingPage />} />
          </Routes>
        </MemoryRouter>
      </ModeProvider>
    </QueryClientProvider>,
  );
}

describe('ApAgingPage (FR-83)', () => {
  it('renders the suppliers grid the server sent, as at the date asked for', async () => {
    getApAgingMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText('Acme Supplies')).toBeInTheDocument());
    expect(getApAgingMock).toHaveBeenCalledWith('2026-09-30');
    expect(screen.getByText('As at 30 September 2026')).toBeInTheDocument();
    // The row total is the server's, rendered once in the row and once in
    // the footer — never re-added from the buckets beside it (A6).
    expect(screen.getAllByText('৳ 57,000.00').length).toBeGreaterThanOrEqual(2);
  });

  /**
   * M-03/D4: the same figures, two vocabularies. A mode switch changes what
   * the report is called; it never changes what it says, and it never gives
   * either reader a number the other cannot see.
   */
  it("names the report in the reader's own words without changing a figure", async () => {
    getApAgingMock.mockResolvedValue(report());
    const simple = renderPage('SIMPLE');
    await waitFor(() =>
      expect(screen.getByText('Money you owe, by how late it is')).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.getAllByText('৳ 45,000.00').length).toBeGreaterThanOrEqual(1),
    );
    simple.unmount();

    renderPage('ACCOUNTING');
    await waitFor(() => expect(screen.getByText('Accounts payable aging')).toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getAllByText('৳ 45,000.00').length).toBeGreaterThanOrEqual(1),
    );
  });

  it('opens the bills behind a cell', async () => {
    getApAgingMock.mockResolvedValue(report());
    getApAgingDetailMock.mockResolvedValue([bill()]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Acme Supplies')).toBeInTheDocument());
    await user.click(
      screen.getByRole('button', {
        name: 'Acme Supplies, Over 90 days overdue, ৳ 45,000.00, 3 documents',
      }),
    );

    await waitFor(() =>
      expect(getApAgingDetailMock).toHaveBeenCalledWith({
        asOf: '2026-09-30',
        partyId: 'v-1',
        bucket: '90+',
      }),
    );
    const panel = within(await screen.findByRole('region', { name: /Acme Supplies/ }));
    expect(panel.getByText('BILL-2026-000004')).toBeInTheDocument();
    // C-02: overdue says the word rather than relying on a colour.
    expect(panel.getByText('Overdue')).toBeInTheDocument();
  });

  /** The endpoint does not exist yet. The page says so rather than showing
   * an invented ৳ 0.00, which on this report would read as "you owe
   * nobody anything" — a statement a founder would act on. */
  it('shows no figures at all when the server cannot answer', async () => {
    getApAgingMock.mockRejectedValue(new Error('offline'));
    renderPage();

    await waitFor(() => expect(screen.getByText("Couldn't load this")).toBeInTheDocument());
    expect(screen.queryByText('Acme Supplies')).not.toBeInTheDocument();
    expect(screen.queryByText('৳ 0.00')).not.toBeInTheDocument();
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { VendorStatementDto } from '@/api/endpoints/party-statements.js';
import { ModeProvider } from '@/mode';
import { VendorStatementPage } from './vendor-statement-page.js';

const { getVendorStatementMock, useThemeMock } = vi.hoisted(() => ({
  getVendorStatementMock: vi.fn(),
  useThemeMock: vi.fn(),
}));
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});
vi.mock('@/api/endpoints/party-statements.js', () => ({
  getCustomerStatement: vi.fn(),
  getVendorStatement: getVendorStatementMock,
}));

function statement(overrides: Partial<VendorStatementDto> = {}): VendorStatementDto {
  return {
    vendor: {
      id: 'v-1',
      name: 'Acme Supplies',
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
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    from: '2026-09-01T00:00:00.000Z',
    to: '2026-09-30T00:00:00.000Z',
    openingBalance: '0.00',
    closingBalance: '45000.00',
    totalCharges: '45000.00',
    totalPayments: '0.00',
    lines: [
      {
        date: '2026-09-02T00:00:00.000Z',
        kind: 'BILL',
        reference: 'BILL-2026-000004',
        description: 'Cabling and fittings',
        charge: '45000.00',
        payment: null,
        balance: '45000.00',
        invoiceId: null,
        billId: 'bill-4',
        journalEntryId: 'entry-9',
      },
    ],
    aging: [
      { label: 'CURRENT', amount: '0.00' },
      { label: '1-30', amount: '45000.00' },
      { label: '31-60', amount: '0.00' },
      { label: '61-90', amount: '0.00' },
      { label: '90+', amount: '0.00' },
    ],
    generatedAt: '2026-10-01T10:00:00.000Z',
    ...overrides,
  };
}

function renderPage() {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ModeProvider initialMode="SIMPLE">
        <MemoryRouter initialEntries={['/vendors/v-1/statement?from=2026-09-01&to=2026-09-30']}>
          <Routes>
            <Route path="/vendors/:id/statement" element={<VendorStatementPage />} />
          </Routes>
        </MemoryRouter>
      </ModeProvider>
    </QueryClientProvider>,
  );
}

describe('VendorStatementPage (FR-84)', () => {
  it('renders the supplier statement for the period in the URL', async () => {
    getVendorStatementMock.mockResolvedValue(statement());
    renderPage();

    await waitFor(() => expect(screen.getByText('Acme Supplies')).toBeInTheDocument());
    expect(getVendorStatementMock).toHaveBeenCalledWith('v-1', {
      from: '2026-09-01',
      to: '2026-09-30',
    });
    expect(screen.getByText('1 September 2026 to 30 September 2026')).toBeInTheDocument();
  });

  /**
   * The column above a supplier's bills says "Billed", not "Charged" — the
   * same table, the other side of it. Getting this wrong would read as
   * though the business had invoiced its own supplier.
   */
  it("names the columns from the payer's side", async () => {
    getVendorStatementMock.mockResolvedValue(statement());
    renderPage();

    await waitFor(() => expect(screen.getByText('BILL-2026-000004')).toBeInTheDocument());
    expect(screen.getByText('Billed (৳)')).toBeInTheDocument();
    expect(screen.getByText('Paid (৳)')).toBeInTheDocument();
  });

  /** T-07: a bill line opens the bill, which is what you check the
   * supplier's own paperwork against. */
  it('links each line to the bill behind it', async () => {
    getVendorStatementMock.mockResolvedValue(statement());
    renderPage();

    await waitFor(() => expect(screen.getByText('BILL-2026-000004')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'BILL-2026-000004' })).toHaveAttribute(
      'href',
      '/bills/bill-4',
    );
  });

  /** A6: the closing balance is the server's figure, not the sum of the
   * lines shown. This fixture's total agrees; the customer statement's
   * suite has the deliberately-disagreeing case. */
  it("renders the server's closing balance and its aging", async () => {
    getVendorStatementMock.mockResolvedValue(statement());
    renderPage();

    await waitFor(() => expect(screen.getByText('Acme Supplies')).toBeInTheDocument());
    expect(screen.getAllByText('৳ 45,000.00').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('1–30 days overdue')).toBeInTheDocument();
  });

  /** The endpoint does not exist yet. */
  it('renders no table when the server cannot answer', async () => {
    getVendorStatementMock.mockRejectedValue(new Error('offline'));
    renderPage();

    await waitFor(() => expect(screen.getByText("Couldn't load this")).toBeInTheDocument());
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

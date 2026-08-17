import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { ClientDto, DealDto, InvoiceDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { DealDetailPage } from './deal-detail-page.js';

const { getDealMock, getClientMock, listInvoicesMock, markDealCompletedMock, archiveDealMock } =
  vi.hoisted(() => ({
    getDealMock: vi.fn(),
    getClientMock: vi.fn(),
    listInvoicesMock: vi.fn(),
    markDealCompletedMock: vi.fn(),
    archiveDealMock: vi.fn(),
  }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    dealsApi: {
      getDeal: getDealMock,
      markDealCompleted: markDealCompletedMock,
      archiveDeal: archiveDealMock,
    },
    clientDueApi: { getClient: getClientMock, listInvoices: listInvoicesMock },
  };
});

function deal(overrides: Partial<DealDto> = {}): DealDto {
  return {
    id: 'deal-1',
    clientId: 'client-1',
    title: 'Website Rebuild',
    description: null,
    totalValue: '1050.00',
    startDate: '2026-07-01T00:00:00.000Z',
    expectedDeliveryDate: null,
    paymentTerms: null,
    deliverables: null,
    includedFeatures: null,
    notes: null,
    status: 'ACTIVE',
    createdByFounderId: 'founder-1',
    completedAt: null,
    archivedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    ...overrides,
  };
}

function client(): ClientDto {
  return {
    id: 'client-1',
    name: 'Acme Corp',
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
    createdAt: '2026-07-01T00:00:00.000Z',
  };
}

function invoice(overrides: Partial<InvoiceDto> = {}): InvoiceDto {
  return {
    id: 'inv-1',
    clientId: 'client-1',
    dealId: 'deal-1',
    invoiceNumber: 'INV-2026-000001',
    issueDate: '2026-07-01T00:00:00.000Z',
    dueDate: '2026-07-16T00:00:00.000Z',
    revenueAccountId: 'account-1',
    subtotal: '1000.00',
    vatExempt: false,
    vatExemptReason: null,
    vatAmount: '50.00',
    createdByFounderId: 'founder-1',
    archivedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    totalAmount: '1050.00',
    totalReceived: '0.00',
    outstandingAmount: '1050.00',
    status: 'UNPAID',
    overdue: false,
    paymentPercentage: 0,
    ...overrides,
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/deals/deal-1']}>
          <Routes>
            <Route path="/deals/:id" element={<DealDetailPage />} />
          </Routes>
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('DealDetailPage', () => {
  it('shows the empty state when the deal has no invoices yet', async () => {
    getDealMock.mockResolvedValue(deal());
    getClientMock.mockResolvedValue(client());
    listInvoicesMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Website Rebuild')).toBeInTheDocument());
    expect(screen.getByText('No invoices yet')).toBeInTheDocument();
  });

  it("lists the deal's own invoices with payment percentage", async () => {
    getDealMock.mockResolvedValue(deal());
    getClientMock.mockResolvedValue(client());
    listInvoicesMock.mockResolvedValue([invoice({ paymentPercentage: 50 })]);
    renderPage();

    await waitFor(() => expect(screen.getByText('INV-2026-000001')).toBeInTheDocument());
    // N-06: percentages carry one decimal, always. This assertion used to
    // read `'50%'` and was pinning the violation it was meant to guard —
    // the page rendered `paymentPercentage.toFixed(0)`, so a deal whose
    // invoices were 50% and 33.3% paid printed one of them without its
    // decimal and the column stopped aligning. The figure is unchanged;
    // only its typesetting is.
    expect(screen.getByText('50.0%')).toBeInTheDocument();
  });

  it('does not offer New Invoice or Mark Completed for a cancelled deal', async () => {
    getDealMock.mockResolvedValue(deal({ status: 'CANCELLED' }));
    getClientMock.mockResolvedValue(client());
    listInvoicesMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Website Rebuild')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'New Invoice' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark Completed' })).not.toBeInTheDocument();
  });
});

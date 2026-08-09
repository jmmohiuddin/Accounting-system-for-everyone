import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { ClientActivityItemDto, ClientDto, DealDto, InvoiceDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { ClientDetailPage } from './client-detail-page.js';

const {
  getClientMock,
  listInvoicesMock,
  getClientActivityMock,
  archiveClientMock,
  listDealsMock,
  listTagsMock,
  listTagsForEntityMock,
} = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  listInvoicesMock: vi.fn(),
  getClientActivityMock: vi.fn(),
  archiveClientMock: vi.fn(),
  listDealsMock: vi.fn(),
  listTagsMock: vi.fn(),
  listTagsForEntityMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    clientDueApi: {
      getClient: getClientMock,
      listInvoices: listInvoicesMock,
      getClientActivity: getClientActivityMock,
      archiveClient: archiveClientMock,
    },
    dealsApi: { listDeals: listDealsMock },
    tagsApi: { listTags: listTagsMock, listTagsForEntity: listTagsForEntityMock },
  };
});

function client(overrides: Partial<ClientDto> = {}): ClientDto {
  return {
    id: 'client-1',
    name: 'Acme Corp',
    contactInfo: 'billing@acme.test',
    companyName: null,
    phone: null,
    email: null,
    address: null,
    logoUrl: null,
    notes: null,
    archivedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    ...overrides,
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

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/clients/client-1']}>
          <Routes>
            <Route path="/clients/:id" element={<ClientDetailPage />} />
          </Routes>
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

function mockDefaults(
  overrides: {
    invoices?: InvoiceDto[];
    deals?: DealDto[];
    activity?: ClientActivityItemDto[];
  } = {},
) {
  getClientMock.mockResolvedValue(client());
  listInvoicesMock.mockResolvedValue(overrides.invoices ?? []);
  listDealsMock.mockResolvedValue(overrides.deals ?? []);
  getClientActivityMock.mockResolvedValue(overrides.activity ?? []);
  listTagsMock.mockResolvedValue([]);
  listTagsForEntityMock.mockResolvedValue([]);
}

describe('ClientDetailPage', () => {
  it('shows the empty state when the client has no deals yet', async () => {
    mockDefaults();
    renderPage();

    await waitFor(() => expect(screen.getByText('Acme Corp')).toBeInTheDocument());
    expect(screen.getByText('No deals yet')).toBeInTheDocument();
  });

  it('lists deals with their status and total value', async () => {
    mockDefaults({ deals: [deal(), deal({ id: 'deal-2', title: 'Retainer', status: 'DRAFT' })] });
    renderPage();

    await waitFor(() => expect(screen.getByText('Website Rebuild')).toBeInTheDocument());
    expect(screen.getByText('Retainer')).toBeInTheDocument();
    expect(screen.getByText('ACTIVE')).toBeInTheDocument();
    expect(screen.getByText('DRAFT')).toBeInTheDocument();
  });

  it('shows the aggregated outstanding amount across every invoice', async () => {
    mockDefaults({
      invoices: [
        invoice({ outstandingAmount: '500.00' }),
        invoice({ id: 'inv-2', outstandingAmount: '250.00' }),
      ],
    });
    renderPage();

    await waitFor(() => expect(screen.getByText('Acme Corp')).toBeInTheDocument());
    expect(screen.getByText('৳750.00')).toBeInTheDocument();
  });

  it('renders the live-derived Client Activity feed', async () => {
    mockDefaults({
      activity: [
        {
          type: 'DEAL_CREATED',
          occurredAt: '2026-07-01T00:00:00.000Z',
          summary: 'Deal created: Website Rebuild',
          dealId: 'deal-1',
        },
      ],
    });
    renderPage();

    // Exact match, not a substring regex -- the page renders `item.summary`
    // verbatim with no added label prefix (a prior draft double-prefixed
    // this, e.g. "Deal created: Deal created: Website Rebuild", which a
    // substring match would have missed).
    await waitFor(() =>
      expect(screen.getByText('Deal created: Website Rebuild')).toBeInTheDocument(),
    );
  });
});

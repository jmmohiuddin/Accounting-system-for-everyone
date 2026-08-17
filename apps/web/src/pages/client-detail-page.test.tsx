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
  getClientDueReportMock,
} = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  listInvoicesMock: vi.fn(),
  getClientActivityMock: vi.fn(),
  archiveClientMock: vi.fn(),
  listDealsMock: vi.fn(),
  listTagsMock: vi.fn(),
  listTagsForEntityMock: vi.fn(),
  getClientDueReportMock: vi.fn(),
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
      getClientDueReport: getClientDueReportMock,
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
    paymentTermDays: 15,
    creditLimit: null,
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

/** The company Client Due report, which is where this page's Outstanding
 * figure comes from — the API sums each client's outstanding invoices in
 * `Prisma.Decimal` and ships the answer as a string. */
function clientDueReport(totalDue: string | null) {
  return {
    companyTotalDue: totalDue ?? '0.00',
    overdueTotal: '0.00',
    aging: [],
    clients: totalDue === null ? [] : [{ client: client(), totalDue, invoices: [] }],
  };
}

function mockDefaults(
  overrides: {
    invoices?: InvoiceDto[];
    deals?: DealDto[];
    activity?: ClientActivityItemDto[];
    /** `null` means the client is absent from the report. */
    totalDue?: string | null;
  } = {},
) {
  getClientMock.mockResolvedValue(client());
  listInvoicesMock.mockResolvedValue(overrides.invoices ?? []);
  listDealsMock.mockResolvedValue(overrides.deals ?? []);
  getClientActivityMock.mockResolvedValue(overrides.activity ?? []);
  listTagsMock.mockResolvedValue([]);
  listTagsForEntityMock.mockResolvedValue([]);
  getClientDueReportMock.mockResolvedValue(
    clientDueReport(overrides.totalDue === undefined ? '0.00' : overrides.totalDue),
  );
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

  /**
   * ── A6: the outstanding figure is read, not added up here ────────────
   *
   * This test used to hand the page two invoices of `500.00` and `250.00`
   * and assert `৳ 750.00` — which passed only because the page was doing
   * `invoices.reduce((sum, i) => sum + Number(i.outstandingAmount), 0)`.
   * That is the browser performing arithmetic on money, in floats, on
   * strings the API keeps exact precisely so that nothing does.
   *
   * The fixture now deliberately gives the invoice list amounts that do
   * NOT add up to the report's total. If the page ever goes back to
   * summing the list it will render `৳ 999.00` and this fails — which is
   * the only way a test can tell "read the server's answer" apart from
   * "computed the same answer by luck".
   */
  it("takes the outstanding figure from the API's total, never from summing the invoice list", async () => {
    mockDefaults({
      totalDue: '750.00',
      invoices: [
        invoice({ outstandingAmount: '111.00' }),
        invoice({ id: 'inv-2', outstandingAmount: '888.00' }),
      ],
    });
    renderPage();

    await waitFor(() => expect(screen.getByText('Acme Corp')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText('৳ 750.00')).toBeInTheDocument());
    expect(screen.queryByText('৳ 999.00')).not.toBeInTheDocument();
  });

  /** N-07/FR-164: a figure that could not be computed says so. A zero
   * would be a claim that nothing is owed, which is a different fact from
   * "the server has not told us yet". */
  it('renders "not meaningful" rather than zero when the total has not arrived', async () => {
    mockDefaults({ totalDue: null });
    renderPage();

    await waitFor(() => expect(screen.getByText('Acme Corp')).toBeInTheDocument());
    expect(screen.getByText('not meaningful')).toBeInTheDocument();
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

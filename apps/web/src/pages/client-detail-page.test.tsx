import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { ClientDto, InvoiceDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { ClientDetailPage } from './client-detail-page.js';

const { getClientMock, listInvoicesMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  listInvoicesMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    clientDueApi: {
      getClient: getClientMock,
      listInvoices: listInvoicesMock,
      archiveClient: vi.fn(),
    },
  };
});

function client(overrides: Partial<ClientDto> = {}): ClientDto {
  return {
    id: 'client-1',
    name: 'Acme Corp',
    contactInfo: 'billing@acme.test',
    archivedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    ...overrides,
  };
}

function invoice(overrides: Partial<InvoiceDto> = {}): InvoiceDto {
  return {
    id: 'inv-1',
    clientId: 'client-1',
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

describe('ClientDetailPage', () => {
  it('shows the empty state when the client has no invoices yet', async () => {
    getClientMock.mockResolvedValue(client());
    listInvoicesMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Acme Corp')).toBeInTheDocument());
    expect(screen.getByText('No invoices yet')).toBeInTheDocument();
  });

  it('lists invoices with their status and outstanding amount', async () => {
    getClientMock.mockResolvedValue(client());
    listInvoicesMock.mockResolvedValue([
      invoice(),
      invoice({
        id: 'inv-2',
        invoiceNumber: 'INV-2026-000002',
        status: 'PAID',
        outstandingAmount: '0.00',
      }),
    ]);
    renderPage();

    await waitFor(() => expect(screen.getByText('INV-2026-000001')).toBeInTheDocument());
    expect(screen.getByText('Unpaid')).toBeInTheDocument();
    expect(screen.getByText('Paid')).toBeInTheDocument();
  });

  it('shows an Overdue badge for a past-due unpaid invoice', async () => {
    getClientMock.mockResolvedValue(client());
    listInvoicesMock.mockResolvedValue([invoice({ overdue: true })]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Overdue')).toBeInTheDocument());
  });
});

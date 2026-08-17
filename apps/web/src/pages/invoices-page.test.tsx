import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { ClientDto, InvoiceDto } from '@nfos/shared';
import { ModeProvider } from '@/mode';
import { InvoicesPage } from './invoices-page.js';

const { listInvoicesMock, listClientsMock } = vi.hoisted(() => ({
  listInvoicesMock: vi.fn(),
  listClientsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    clientDueApi: { listInvoices: listInvoicesMock, listClients: listClientsMock },
  };
});

function client(): ClientDto {
  return {
    id: 'c-1',
    name: 'Rafiq Electronics',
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
  };
}

function invoice(overrides: Partial<InvoiceDto> = {}): InvoiceDto {
  return {
    id: 'inv-1',
    clientId: 'c-1',
    dealId: 'deal-1',
    invoiceNumber: 'INV-2026-000001',
    issueDate: '2026-07-01T00:00:00.000Z',
    dueDate: '2026-07-16T00:00:00.000Z',
    revenueAccountId: 'a-1',
    subtotal: '1000.00',
    vatExempt: false,
    vatExemptReason: null,
    vatAmount: '50.00',
    createdByFounderId: 'f-1',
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
      <ModeProvider initialMode="SIMPLE">
        <MemoryRouter>
          <InvoicesPage />
        </MemoryRouter>
      </ModeProvider>
    </QueryClientProvider>,
  );
}

describe('InvoicesPage (PRD §9)', () => {
  /** The list exists because an invoice used to be reachable only by
   * remembering which client, then which deal, it belonged to. */
  it('lists every invoice with the client it belongs to', async () => {
    listInvoicesMock.mockResolvedValue([invoice()]);
    listClientsMock.mockResolvedValue([client()]);
    renderPage();

    await waitFor(() => expect(screen.getByText('INV-2026-000001')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Rafiq Electronics' })).toHaveAttribute(
      'href',
      '/clients/c-1',
    );
    // The invoice list endpoint is asked for everything, not scoped to a
    // client or a deal — that scoping is what this page exists to escape.
    expect(listInvoicesMock).toHaveBeenCalledWith({});
  });

  /**
   * N-06: percentages carry one decimal, always. A column where 50 renders
   * as `50%` and 33.3 renders as `33.3%` stops aligning, which defeats the
   * tabular figures the rest of the row depends on.
   */
  it('renders payment percentages to one decimal', async () => {
    listInvoicesMock.mockResolvedValue([
      invoice({ paymentPercentage: 50 }),
      invoice({ id: 'inv-2', invoiceNumber: 'INV-2026-000002', paymentPercentage: 33.3 }),
    ]);
    listClientsMock.mockResolvedValue([client()]);
    renderPage();

    await waitFor(() => expect(screen.getByText('50.0%')).toBeInTheDocument());
    expect(screen.getByText('33.3%')).toBeInTheDocument();
  });

  /**
   * A6: filtering selects rows by a flag the server already set. It is not
   * a calculation, and the figures on a filtered row are the same figures
   * as on an unfiltered one — this checks the second half of that.
   */
  it('filters by the overdue flag the server set, without changing any figure', async () => {
    listInvoicesMock.mockResolvedValue([
      invoice({ overdue: true }),
      invoice({
        id: 'inv-2',
        invoiceNumber: 'INV-2026-000002',
        overdue: false,
        outstandingAmount: '200.00',
      }),
    ]);
    listClientsMock.mockResolvedValue([client()]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('INV-2026-000002')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Overdue/ }));

    await waitFor(() => expect(screen.queryByText('INV-2026-000002')).not.toBeInTheDocument());
    expect(screen.getByText('INV-2026-000001')).toBeInTheDocument();
    // Total and Outstanding, both unchanged by the filter. N-05: the
    // currency is in the column header, so the rows carry digits only.
    expect(screen.getAllByText('1,050.00')).toHaveLength(2);
  });

  /** C-02: overdue says the word. The chip is the query; the badge on the
   * row is the fact, and neither relies on a colour. */
  it('says "Overdue" on the row as well as on the filter', async () => {
    listInvoicesMock.mockResolvedValue([invoice({ overdue: true })]);
    listClientsMock.mockResolvedValue([client()]);
    renderPage();

    await waitFor(() => expect(screen.getByText('INV-2026-000001')).toBeInTheDocument());
    // Once in the chip bar, once as the row's status badge.
    expect(screen.getAllByText('Overdue').length).toBeGreaterThanOrEqual(2);
  });

  /** §11.3: never a bare "No data" — the empty state says what will appear
   * here and how the reader gets one. */
  it('explains where an invoice comes from when there are none', async () => {
    listInvoicesMock.mockResolvedValue([]);
    listClientsMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('No invoices yet')).toBeInTheDocument());
    expect(screen.getByText(/An invoice is raised from a deal/)).toBeInTheDocument();
  });

  /** A filter that matches nothing is a different state from a list that
   * is empty — offering "raise your first invoice" to someone who has
   * fourteen of them and filtered them all out would be wrong. */
  it('distinguishes a filter that matches nothing from having no invoices', async () => {
    listInvoicesMock.mockResolvedValue([invoice({ status: 'PAID' })]);
    listClientsMock.mockResolvedValue([client()]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('INV-2026-000001')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Unpaid/ }));

    await waitFor(() =>
      expect(screen.getByText('No invoices match this filter.')).toBeInTheDocument(),
    );
    expect(screen.queryByText('No invoices yet')).not.toBeInTheDocument();
  });
});

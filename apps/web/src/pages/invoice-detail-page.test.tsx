import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientDto, InvoiceWithDetailsDto, MoneyAccountDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { InvoiceDetailPage } from './invoice-detail-page.js';

const { getInvoiceMock, recordReceiptMock, listMoneyAccountsMock, getClientMock, useThemeMock } =
  vi.hoisted(() => ({
    getInvoiceMock: vi.fn(),
    recordReceiptMock: vi.fn(),
    listMoneyAccountsMock: vi.fn(),
    getClientMock: vi.fn(),
    useThemeMock: vi.fn(),
  }));
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    clientDueApi: {
      getInvoice: getInvoiceMock,
      recordReceipt: recordReceiptMock,
      archiveInvoice: vi.fn(),
      getClient: getClientMock,
    },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
  };
});

function invoiceWithDetails(overrides: Partial<InvoiceWithDetailsDto> = {}): InvoiceWithDetailsDto {
  return {
    id: 'inv-1',
    clientId: 'client-1',
    // Nullable for backward compatibility with pre-Deal invoices — this
    // fixture deliberately leaves it null so the (disabled) useDeal() hook
    // never fires, keeping this suite focused on the invoice itself.
    dealId: null,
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
    lines: [
      {
        id: 'line-1',
        description: 'Website design',
        quantity: null,
        unitPrice: null,
        amount: '1000.00',
      },
    ],
    receipts: [],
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
    archivedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
  };
}

function moneyAccount(): MoneyAccountDto {
  return { id: 'ma1', type: 'BANK', name: 'Main Bank', balance: '0.00', archivedAt: null };
}

function renderPage() {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/invoices/inv-1']}>
          <Routes>
            <Route path="/invoices/:id" element={<InvoiceDetailPage />} />
          </Routes>
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('InvoiceDetailPage', () => {
  beforeEach(() => {
    getClientMock.mockResolvedValue(client());
  });

  // The print-only InvoicePrintView (hidden print:block) renders the same
  // invoice number/money figures/"Paid"/"Due" labels a second time in the
  // DOM for real browsers' print media query — jsdom doesn't apply that
  // CSS, so every query below is scoped to the interactive view via
  // `within()` to avoid ambiguous double-matches, never testing the print
  // view itself (see InvoicePrintView's own component instead).
  function interactiveView() {
    return within(screen.getByTestId('invoice-interactive-view'));
  }

  it('shows subtotal, VAT, total, and outstanding', async () => {
    getInvoiceMock.mockResolvedValue(invoiceWithDetails());
    renderPage();

    await waitFor(() => expect(interactiveView().getByText('INV-2026-000001')).toBeInTheDocument());
    // "৳1,000.00" appears twice: the Subtotal stat and the one line's own
    // amount, which happen to match in this single-line fixture.
    expect(interactiveView().getAllByText('৳1,000.00').length).toBeGreaterThanOrEqual(1);
    expect(interactiveView().getByText('৳50.00')).toBeInTheDocument();
    expect(interactiveView().getAllByText('৳1,050.00')).toHaveLength(2); // Total + Outstanding
  });

  it('shows "No receipts recorded yet" until one exists', async () => {
    getInvoiceMock.mockResolvedValue(invoiceWithDetails());
    renderPage();

    await waitFor(() =>
      expect(interactiveView().getByText('No receipts recorded yet.')).toBeInTheDocument(),
    );
  });

  it('does not offer Record Receipt once the invoice is fully paid', async () => {
    getInvoiceMock.mockResolvedValue(
      invoiceWithDetails({ status: 'PAID', outstandingAmount: '0.00' }),
    );
    renderPage();

    await waitFor(() => expect(interactiveView().getByText('Paid')).toBeInTheDocument());
    expect(
      interactiveView().queryByRole('button', { name: 'Record Receipt' }),
    ).not.toBeInTheDocument();
  });

  it('recording a receipt calls the API with the entered amount and Money Location', async () => {
    getInvoiceMock.mockResolvedValue(invoiceWithDetails());
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    recordReceiptMock.mockResolvedValue({
      id: 'receipt-1',
      invoiceId: 'inv-1',
      amount: '600.00',
      moneyAccountId: 'ma1',
      receivedDate: '2026-07-10T00:00:00.000Z',
      journalEntryId: 'entry-1',
      createdByFounderId: 'founder-1',
      createdAt: '2026-07-10T00:00:00.000Z',
    });
    const user = userEvent.setup();
    renderPage();

    await waitFor(() =>
      expect(interactiveView().getByRole('button', { name: 'Record Receipt' })).toBeInTheDocument(),
    );
    await user.click(interactiveView().getByRole('button', { name: 'Record Receipt' }));
    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());

    await user.type(screen.getByLabelText('Amount'), '600.00');
    await user.selectOptions(screen.getByLabelText('Received into'), 'ma1');
    await user.click(screen.getByRole('button', { name: 'Record Receipt' }));

    await waitFor(() =>
      expect(recordReceiptMock).toHaveBeenCalledWith('inv-1', {
        amount: '600.00',
        moneyAccountId: 'ma1',
        method: undefined,
        note: undefined,
      }),
    );
  });
});

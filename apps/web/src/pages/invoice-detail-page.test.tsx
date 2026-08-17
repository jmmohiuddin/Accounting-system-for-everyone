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
    paymentTermDays: 15,
    creditLimit: null,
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

  /**
   * There is now exactly ONE invoice in this DOM.
   *
   * This helper used to exist as a workaround: a separate
   * `<InvoicePrintView>` rendered every money figure and the words "Paid"
   * and "Due" a second time behind `hidden print:block`, and because jsdom
   * applies no print media query, every assertion had to be scoped to
   * escape an ambiguous double-match. P-01 has since been satisfied by
   * folding that component into this page, so the scoping now says only
   * "the invoice, not the page chrome around it" — and the
   * `getAllByText(...).toHaveLength(2)` assertion below is meaningful for
   * the first time, because two matches now means Total and Still owed
   * rather than a second copy of the document.
   */
  function invoiceView() {
    return within(screen.getByTestId('invoice-interactive-view'));
  }

  it('shows subtotal, VAT, total, and outstanding', async () => {
    getInvoiceMock.mockResolvedValue(invoiceWithDetails());
    renderPage();

    await waitFor(() =>
      expect(invoiceView().getAllByText('INV-2026-000001').length).toBeGreaterThan(0),
    );
    // "৳ 1,000.00" is the Subtotal. The line's own amount sits in a money
    // column whose header carries the currency, so it renders unsymbolled
    // (N-05) and does not collide with it.
    expect(invoiceView().getAllByText('৳ 1,000.00').length).toBeGreaterThanOrEqual(1);
    expect(invoiceView().getByText('৳ 50.00')).toBeInTheDocument();
    expect(invoiceView().getAllByText('৳ 1,050.00')).toHaveLength(2); // Total + Still owed
  });

  /**
   * P-01 — "print is a media query, not a second design".
   *
   * The regression this guards is specific and was real: the page rendered
   * the interactive view `print:hidden` beside a whole second component,
   * so the invoice a customer received was built from different markup
   * than the one on screen. The two had already diverged — the print copy
   * had no `tabular-nums` anywhere, including on its Total.
   *
   * So this asserts the shape rather than the styling: one node holds the
   * invoice number, and the element that holds the Total is the same
   * element on both media and carries tabular figures.
   */
  it('renders one invoice for both screen and print, with tabular figures on the Total', async () => {
    getInvoiceMock.mockResolvedValue(invoiceWithDetails());
    renderPage();

    await waitFor(() =>
      expect(invoiceView().getAllByText('INV-2026-000001').length).toBeGreaterThan(0),
    );

    // The number appears exactly twice — the on-screen heading and the
    // print-only masthead. Each is a deliberate piece of chrome around ONE
    // invoice rather than a second rendering of it, and what proves that
    // is the assertion below: there is a single Total, in a single element,
    // read by both media.
    expect(screen.getAllByText('INV-2026-000001')).toHaveLength(2);

    const total = invoiceView().getByText('Total');
    const totalFigure = total.parentElement?.querySelector('dd');
    expect(totalFigure).toHaveTextContent('৳ 1,050.00');
    // N-01/P-04: the Total was the strictest case and the one the old
    // print template got wrong.
    expect(totalFigure?.className).toContain('tabular-nums');
  });

  /** §7.3: `17 Sep 2026`. The old print template rendered `9/17/2026`,
   * which is ambiguous everywhere outside the United States and was on
   * the copy that got emailed to customers. */
  it('writes dates unambiguously', async () => {
    getInvoiceMock.mockResolvedValue(invoiceWithDetails());
    renderPage();

    await waitFor(() => expect(invoiceView().getByText('16 Jul 2026')).toBeInTheDocument());
    expect(invoiceView().getByText('1 Jul 2026')).toBeInTheDocument();
  });

  /** FR-74/FR-77 — the backend has had this endpoint since the accrual
   * conversion and nothing in the product could reach it. */
  it('offers a way to take an amount off the invoice without money moving', async () => {
    getInvoiceMock.mockResolvedValue(invoiceWithDetails());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() =>
      expect(invoiceView().getByRole('button', { name: 'Take an amount off' })).toBeInTheDocument(),
    );
    await user.click(invoiceView().getByRole('button', { name: 'Take an amount off' }));

    expect(await screen.findByText('Issue a credit note')).toBeInTheDocument();
    // The surprise the dialog exists to head off: every other way of
    // reducing what a customer owes involves cash arriving somewhere.
    expect(screen.getByText(/No money moves/)).toBeInTheDocument();
  });

  it('shows "No receipts recorded yet" until one exists', async () => {
    getInvoiceMock.mockResolvedValue(invoiceWithDetails());
    renderPage();

    await waitFor(() =>
      expect(invoiceView().getByText('No receipts recorded yet.')).toBeInTheDocument(),
    );
  });

  it('does not offer Record Receipt once the invoice is fully paid', async () => {
    getInvoiceMock.mockResolvedValue(
      invoiceWithDetails({ status: 'PAID', outstandingAmount: '0.00' }),
    );
    renderPage();

    await waitFor(() => expect(invoiceView().getByText('Paid')).toBeInTheDocument());
    expect(invoiceView().queryByRole('button', { name: 'Record Receipt' })).not.toBeInTheDocument();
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
      expect(invoiceView().getByRole('button', { name: 'Record Receipt' })).toBeInTheDocument(),
    );
    await user.click(invoiceView().getByRole('button', { name: 'Record Receipt' }));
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

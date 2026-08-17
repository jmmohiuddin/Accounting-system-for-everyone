import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { CustomerStatementDto } from '@/api/endpoints/party-statements.js';
import { ModeProvider } from '@/mode';
import { CustomerStatementPage } from './customer-statement-page.js';

const { getCustomerStatementMock, useThemeMock } = vi.hoisted(() => ({
  getCustomerStatementMock: vi.fn(),
  useThemeMock: vi.fn(),
}));
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});
vi.mock('@/api/endpoints/party-statements.js', () => ({
  getCustomerStatement: getCustomerStatementMock,
  getVendorStatement: vi.fn(),
}));

function statement(overrides: Partial<CustomerStatementDto> = {}): CustomerStatementDto {
  return {
    client: {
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
    },
    from: '2026-09-01T00:00:00.000Z',
    to: '2026-09-30T00:00:00.000Z',
    openingBalance: '10000.00',
    closingBalance: '52500.00',
    totalCharges: '82500.00',
    totalPayments: '40000.00',
    lines: [
      {
        date: '2026-09-01T00:00:00.000Z',
        kind: 'OPENING',
        reference: 'Brought forward',
        description: 'Owed at the start of the period',
        charge: null,
        payment: null,
        balance: '10000.00',
        invoiceId: null,
        billId: null,
        journalEntryId: null,
      },
      {
        date: '2026-09-05T00:00:00.000Z',
        kind: 'INVOICE',
        reference: 'INV-2026-000012',
        description: 'Website rebuild, phase two',
        charge: '82500.00',
        payment: null,
        balance: '92500.00',
        invoiceId: 'inv-12',
        billId: null,
        journalEntryId: 'entry-1',
      },
      {
        date: '2026-09-20T00:00:00.000Z',
        kind: 'RECEIPT',
        reference: 'INV-2026-000012',
        description: 'Bank transfer',
        charge: null,
        payment: '40000.00',
        balance: '52500.00',
        invoiceId: 'inv-12',
        billId: null,
        journalEntryId: 'entry-2',
      },
    ],
    aging: [
      { label: 'CURRENT', amount: '52500.00' },
      { label: '1-30', amount: '0.00' },
      { label: '31-60', amount: '0.00' },
      { label: '61-90', amount: '0.00' },
      { label: '90+', amount: '0.00' },
    ],
    generatedAt: '2026-10-01T10:00:00.000Z',
    ...overrides,
  };
}

function renderPage(search = '?from=2026-09-01&to=2026-09-30') {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ModeProvider initialMode="SIMPLE">
        <MemoryRouter initialEntries={[`/clients/c-1/statement${search}`]}>
          <Routes>
            <Route path="/clients/:id/statement" element={<CustomerStatementPage />} />
          </Routes>
        </MemoryRouter>
      </ModeProvider>
    </QueryClientProvider>,
  );
}

describe('CustomerStatementPage (FR-76)', () => {
  it('asks for the period in the URL and states it in words', async () => {
    getCustomerStatementMock.mockResolvedValue(statement());
    renderPage();

    await waitFor(() => expect(screen.getByText('Rafiq Electronics')).toBeInTheDocument());
    expect(getCustomerStatementMock).toHaveBeenCalledWith('c-1', {
      from: '2026-09-01',
      to: '2026-09-30',
    });
    // §7.3: long-form dates in prose, and never relative time — a period a
    // statement covers is never "last month".
    expect(screen.getByText('1 September 2026 to 30 September 2026')).toBeInTheDocument();
  });

  /**
   * ── A6, and the reason this is the test that matters most ─────────────
   *
   * The running balance is the figure a customer disputes. It is the
   * server's, and the page reads it. The fixture is deliberately built so
   * that a client which recomputed the column — previous + charge −
   * payment — would produce the SAME numbers, and then the second half of
   * the test breaks that agreement on purpose: a statement whose last
   * balance does not follow from the line above it must still render the
   * server's figure, because the alternative is a client that always
   * agrees with itself and can therefore never surface a server bug.
   */
  it('renders the running balance the server computed, even where it does not follow', async () => {
    getCustomerStatementMock.mockResolvedValue(
      statement({
        lines: statement().lines.map((line, index) =>
          index === 2 ? { ...line, balance: '777.00' } : line,
        ),
        closingBalance: '777.00',
      }),
    );
    renderPage();

    await waitFor(() => expect(screen.getByText('Rafiq Electronics')).toBeInTheDocument());
    expect(screen.getAllByText('777.00').length).toBeGreaterThanOrEqual(1);
    // 52,500 would be the arithmetic answer. Nothing on this page does it.
    expect(screen.queryByText('52,500.00')).not.toBeInTheDocument();
  });

  /**
   * N-03a: charges and payments are two labelled columns of positive
   * amounts, NOT a change column. Signing them (`+82,500` / `−40,000`)
   * would say a payment of ৳ 40,000 was a decrease of ৳ 40,000 in
   * something the column never names.
   *
   * C-01: and neither is coloured. The reader knows which is which from
   * the header above it and the position it sits in.
   */
  it('shows charges and payments as plain positive amounts in labelled columns', async () => {
    getCustomerStatementMock.mockResolvedValue(statement());
    renderPage();

    await waitFor(() => expect(screen.getAllByText('INV-2026-000012').length).toBeGreaterThan(0));
    expect(screen.getAllByText('82,500.00').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('40,000.00').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('+82,500.00')).not.toBeInTheDocument();
    expect(screen.queryByText('-40,000.00')).not.toBeInTheDocument();
  });

  /** D3/T-07: every line with a document behind it opens it. A customer
   * arguing about a balance is arguing about one of these lines. */
  it('links each line to the document behind it, and leaves the opening balance plain', async () => {
    getCustomerStatementMock.mockResolvedValue(statement());
    renderPage();

    await waitFor(() => expect(screen.getAllByText('INV-2026-000012').length).toBeGreaterThan(0));
    expect(screen.getAllByRole('link', { name: 'INV-2026-000012' })[0]).toHaveAttribute(
      'href',
      '/invoices/inv-12',
    );
    // Nothing sits behind "brought forward", so it is text rather than a
    // link that promises a destination which does not exist.
    expect(screen.queryByRole('link', { name: 'Brought forward' })).not.toBeInTheDocument();
  });

  /** A-06: a financial table names itself before it lists anything, and
   * says what its least obvious column means — the last column is the
   * balance AFTER the line, not the line's own amount. */
  it('captions the table and explains the running-balance column', async () => {
    getCustomerStatementMock.mockResolvedValue(statement());
    renderPage();

    await waitFor(() => expect(screen.getAllByText('INV-2026-000012').length).toBeGreaterThan(0));
    expect(
      screen.getByText(/Everything Rafiq Electronics was charged and everything they paid/),
    ).toBeInTheDocument();
    expect(screen.getByText(/what was owed after that line/)).toBeInTheDocument();
  });

  /** Moving the period changes the opening balance, so the request is
   * re-issued rather than the existing rows being filtered in place. */
  it('re-asks the server when the period moves', async () => {
    getCustomerStatementMock.mockResolvedValue(statement());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Rafiq Electronics')).toBeInTheDocument());
    const from = screen.getByLabelText('From');
    await user.clear(from);
    await user.type(from, '2026-08-01');

    await waitFor(() =>
      expect(getCustomerStatementMock).toHaveBeenCalledWith('c-1', {
        from: '2026-08-01',
        to: '2026-09-30',
      }),
    );
  });

  /** P-03: this document leaves the building, so it says when it was made
   * and who it is for. */
  it('carries a generation timestamp and a confidentiality line', async () => {
    getCustomerStatementMock.mockResolvedValue(statement());
    renderPage();

    await waitFor(() =>
      expect(screen.getByText(/Generated 1 October 2026 at 10:00 UTC/)).toBeInTheDocument(),
    );
    expect(
      screen.getByText('Confidential — intended only for Rafiq Electronics.'),
    ).toBeInTheDocument();
  });

  /** The endpoint does not exist yet. A statement is a document someone
   * acts on, so an absent one says so rather than rendering an empty
   * table that would read as "nothing happened this month". */
  it('renders no table at all when the server cannot answer', async () => {
    getCustomerStatementMock.mockRejectedValue(new Error('offline'));
    renderPage();

    await waitFor(() => expect(screen.getByText("Couldn't load this")).toBeInTheDocument());
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  /** The closing balance is split by how late it is, so the reader knows
   * whether ৳ 52,500 is a normal month or a problem. */
  it('shows how late the closing balance is', async () => {
    getCustomerStatementMock.mockResolvedValue(statement());
    renderPage();

    await waitFor(() => expect(screen.getByText('Rafiq Electronics')).toBeInTheDocument());
    const heading = screen.getByRole('heading', { name: /How late the ৳ 52,500.00 is/ });
    expect(heading).toBeInTheDocument();
    expect(within(heading.parentElement!).getByText('Not due yet')).toBeInTheDocument();
  });
});

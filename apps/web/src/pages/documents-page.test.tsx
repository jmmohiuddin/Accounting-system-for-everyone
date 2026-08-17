import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ModeProvider, describeTier1Violations, findTier1Violations, type Mode } from '@/mode';
import { NotificationProvider } from '@/providers';
import { installLocalStorageStub } from '@/mode/test-local-storage.js';
import { DocumentsPage } from './documents-page.js';

installLocalStorageStub();

const mocks = vi.hoisted(() => ({
  listDocuments: vi.fn(),
  listClients: vi.fn(),
  listInvoices: vi.fn(),
  listVendors: vi.fn(),
  listBills: vi.fn(),
  listDeals: vi.fn(),
  listAssets: vi.fn(),
  listOfficeExpenses: vi.fn(),
  listMoneyDeposits: vi.fn(),
  listFounders: vi.fn(),
}));

vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    documentsApi: { listDocuments: mocks.listDocuments },
    clientDueApi: { listClients: mocks.listClients, listInvoices: mocks.listInvoices },
    vendorDueApi: { listVendors: mocks.listVendors, listBills: mocks.listBills },
    dealsApi: { listDeals: mocks.listDeals },
    assetRegisterApi: { listAssets: mocks.listAssets },
    officeExpensesApi: { listOfficeExpenses: mocks.listOfficeExpenses },
    moneyDepositsApi: { listMoneyDeposits: mocks.listMoneyDeposits },
    foundersApi: { listFounders: mocks.listFounders },
  };
});

function renderPage(mode: Mode = 'SIMPLE') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ModeProvider initialMode={mode}>
          {/* DocumentList reports a failed download through the shared
              notifier, so the page cannot be mounted without one. */}
          <NotificationProvider>
            <DocumentsPage />
          </NotificationProvider>
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

// Call counts are load-bearing below ("loads only the register it was
// asked about"), and a spy carrying another test's calls would make that
// assertion pass or fail for reasons unrelated to it.
beforeEach(() => {
  vi.clearAllMocks();
  mocks.listFounders.mockResolvedValue([]);
  mocks.listDocuments.mockResolvedValue([]);
  mocks.listClients.mockResolvedValue([{ id: 'c1', name: 'Acme Ltd' }]);
  mocks.listInvoices.mockResolvedValue([{ id: 'i1', invoiceNumber: 'INV-2026-0001' }]);
  mocks.listVendors.mockResolvedValue([{ id: 'v1', name: 'Paper Supplies' }]);
  mocks.listBills.mockResolvedValue([{ id: 'b1', billNumber: 'BILL-2026-0001' }]);
  mocks.listDeals.mockResolvedValue([{ id: 'd1', title: 'Website rebuild' }]);
  mocks.listAssets.mockResolvedValue([{ id: 'a1', name: 'Delivery van' }]);
  mocks.listOfficeExpenses.mockResolvedValue([
    { id: 'o1', date: '2026-08-01T00:00:00.000Z', description: 'Stationery', category: 'Supplies' },
  ]);
  mocks.listMoneyDeposits.mockResolvedValue([
    { id: 'm1', date: '2026-08-02T00:00:00.000Z', note: 'Owner top-up', reason: 'OWNER_CAPITAL' },
  ]);
});

describe('DocumentsPage (PRD 71)', () => {
  /**
   * The gap has to be stated BEFORE the reader searches and fails. Someone
   * looking for a file they know they uploaded will otherwise conclude it
   * was lost, which is a much worse thing to believe about a system that
   * keeps your records.
   */
  it('says up front that it cannot list every file at once', async () => {
    renderPage();
    expect(screen.getByText('Files are listed one record at a time, for now')).toBeInTheDocument();
    expect(screen.getByText(/no way yet to see every file at once/i)).toBeInTheDocument();
  });

  it('asks for nothing until a kind of record has been chosen', async () => {
    renderPage();

    await waitFor(() => expect(screen.getByText('No record chosen yet')).toBeInTheDocument());
    // Eight registers loaded to answer a question nobody has asked yet is
    // the reason each picker is its own component.
    expect(mocks.listClients).not.toHaveBeenCalled();
    expect(mocks.listInvoices).not.toHaveBeenCalled();
    expect(mocks.listDocuments).not.toHaveBeenCalled();
  });

  it('loads only the register it was asked about', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.selectOptions(screen.getByLabelText('Kind of record'), 'invoice');

    await waitFor(() => expect(mocks.listInvoices).toHaveBeenCalledTimes(1));
    expect(mocks.listClients).not.toHaveBeenCalled();
    expect(mocks.listVendors).not.toHaveBeenCalled();
    expect(mocks.listAssets).not.toHaveBeenCalled();
  });

  it('shows the record’s files once the record is chosen', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.selectOptions(screen.getByLabelText('Kind of record'), 'invoice');
    await waitFor(() => expect(screen.getByText('INV-2026-0001')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Record'), 'i1');

    // Reused, never reimplemented: a document reached from here and the
    // same document reached from its detail page must not behave
    // differently.
    await waitFor(() =>
      expect(mocks.listDocuments).toHaveBeenCalledWith({
        linkedEntityType: 'invoice',
        linkedEntityId: 'i1',
      }),
    );
    // The real section, not a re-rendering of it — the same upload action
    // the detail pages carry.
    expect(screen.getByRole('button', { name: /Upload Document/ })).toBeInTheDocument();
  });

  /**
   * A stale id is the one way this page could show a confident wrong
   * answer: `GET /documents` does not check that the id belongs to the
   * type, so asking for an invoice's documents under a client's id returns
   * an empty list rather than an error — indistinguishable from a record
   * with no files.
   */
  it('drops the chosen record when the kind of record changes', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.selectOptions(screen.getByLabelText('Kind of record'), 'invoice');
    await waitFor(() => expect(screen.getByText('INV-2026-0001')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Record'), 'i1');
    await waitFor(() => expect(mocks.listDocuments).toHaveBeenCalled());

    await user.selectOptions(screen.getByLabelText('Kind of record'), 'client');

    await waitFor(() => expect(screen.getByText('No record chosen yet')).toBeInTheDocument());
    // Never asked about a client under an invoice's id.
    for (const call of mocks.listDocuments.mock.calls) {
      expect(call[0]).not.toEqual({ linkedEntityType: 'client', linkedEntityId: 'i1' });
    }
  });

  it('offers all eight kinds a document can be attached to', () => {
    renderPage();
    const options = Array.from(
      screen.getByLabelText('Kind of record').querySelectorAll('option'),
    ).map((option) => option.getAttribute('value'));

    // The eight `entityType` values the detail pages already pass to
    // DocumentList. A mismatch here would show an empty list for a record
    // that has files.
    expect(options).toEqual([
      '',
      'client',
      'invoice',
      'vendor',
      'bill',
      'deal',
      'asset',
      'office-expense',
      'money-deposit',
    ]);
  });

  describe('vocabulary', () => {
    it('names the register the way the sidebar already names it, per mode', async () => {
      const { unmount } = renderPage('SIMPLE');
      // A reader who found this page under "Equipment" should not be asked
      // to choose "Assets" once they arrive.
      expect(screen.getByRole('option', { name: 'Equipment' })).toBeInTheDocument();
      unmount();

      renderPage('ACCOUNTING');
      expect(screen.getByRole('option', { name: 'Assets' })).toBeInTheDocument();
    });

    /**
     * The state `mode/simple-mode-vocabulary.test.tsx` renders a screen in
     * once it joins SIMPLE_SCREENS: mounted, nothing chosen, no query
     * fired. Asserted here too, so that guard's entry cannot be the first
     * thing to discover a leak in copy this workstream owns.
     */
    it('carries no Tier 1 term before anything has been chosen', async () => {
      const { container } = renderPage('SIMPLE');

      await waitFor(() => expect(screen.getByText('No record chosen yet')).toBeInTheDocument());
      const violations = findTier1Violations(container);
      expect(violations, describeTier1Violations(violations)).toEqual([]);
    });

    it('carries no Tier 1 term in Simple mode, files and all', async () => {
      const user = userEvent.setup();
      const { container } = renderPage('SIMPLE');

      await user.selectOptions(screen.getByLabelText('Kind of record'), 'asset');
      await waitFor(() => expect(screen.getByText('Delivery van')).toBeInTheDocument());
      await user.selectOptions(screen.getByLabelText('Record'), 'a1');
      await waitFor(() => expect(screen.getByText('No documents yet.')).toBeInTheDocument());

      const violations = findTier1Violations(container);
      expect(violations, describeTier1Violations(violations)).toEqual([]);
    });
  });
});

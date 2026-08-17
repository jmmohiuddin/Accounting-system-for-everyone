import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { AccountSummaryDto, BillDto, BillWithDetailsDto, VendorDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { VendorDetailPage } from './vendor-detail-page.js';

const { getVendorMock, listBillsMock, createBillMock, listAccountsMock } = vi.hoisted(() => ({
  getVendorMock: vi.fn(),
  listBillsMock: vi.fn(),
  createBillMock: vi.fn(),
  listAccountsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    vendorDueApi: {
      getVendor: getVendorMock,
      listBills: listBillsMock,
      createBill: createBillMock,
      archiveVendor: vi.fn(),
    },
    accountsApi: { listAccounts: listAccountsMock },
  };
});

function vendor(overrides: Partial<VendorDto> = {}): VendorDto {
  return {
    id: 'vendor-1',
    name: 'Acme Supplies',
    contactInfo: 'ap@acme.test',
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

function bill(overrides: Partial<BillDto> = {}): BillDto {
  return {
    id: 'bill-1',
    vendorId: 'vendor-1',
    billNumber: 'BILL-2026-000001',
    vendorReferenceNumber: null,
    billDate: '2026-07-01T00:00:00.000Z',
    dueDate: '2026-08-01T00:00:00.000Z',
    categoryAccountId: 'account-1',
    subtotal: '1000.00',
    createdByFounderId: 'founder-1',
    archivedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    totalAmount: '1000.00',
    totalPaid: '0.00',
    outstandingAmount: '1000.00',
    status: 'UNPAID',
    overdue: false,
    ...overrides,
  };
}

function billWithDetails(overrides: Partial<BillWithDetailsDto> = {}): BillWithDetailsDto {
  return { ...bill(), lines: [], payments: [], ...overrides };
}

const EXPENSE_CATEGORY: AccountSummaryDto = {
  id: 'account-1',
  code: '6400',
  name: 'Professional Fees',
  type: 'EXPENSE',
  equitySubtype: null,
  founderId: null,
  archivedAt: null,
  systemRole: null,
  liquidityClass: null,
  incomeStatementClass: null,
  cashFlowClass: null,
  parentAccountId: null,
  isContra: false,
  contraOfAccountId: null,
  isSystem: false,
  normalBalance: 'DEBIT',
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/vendors/vendor-1']}>
          <Routes>
            <Route path="/vendors/:id" element={<VendorDetailPage />} />
          </Routes>
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('VendorDetailPage', () => {
  it('shows the empty state when the vendor has no bills yet', async () => {
    getVendorMock.mockResolvedValue(vendor());
    listBillsMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Acme Supplies')).toBeInTheDocument());
    expect(screen.getByText('No bills yet')).toBeInTheDocument();
  });

  it('lists bills with their status, due date, and outstanding amount', async () => {
    getVendorMock.mockResolvedValue(vendor());
    listBillsMock.mockResolvedValue([
      bill(),
      bill({
        id: 'bill-2',
        billNumber: 'BILL-2026-000002',
        status: 'PAID',
        outstandingAmount: '0.00',
      }),
    ]);
    renderPage();

    await waitFor(() => expect(screen.getByText('BILL-2026-000001')).toBeInTheDocument());
    expect(screen.getByText('Unpaid')).toBeInTheDocument();
    expect(screen.getByText('Paid')).toBeInTheDocument();
  });

  it('shows an Overdue badge for a past-due unpaid bill', async () => {
    getVendorMock.mockResolvedValue(vendor());
    listBillsMock.mockResolvedValue([bill({ overdue: true })]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Overdue')).toBeInTheDocument());
  });

  it('shows the vendor reference number when one was recorded', async () => {
    getVendorMock.mockResolvedValue(vendor());
    listBillsMock.mockResolvedValue([bill({ vendorReferenceNumber: 'VND-INV-99123' })]);
    renderPage();

    await waitFor(() => expect(screen.getByText('VND-INV-99123')).toBeInTheDocument());
  });

  it('creating a bill submits the founder-supplied due date (no default term)', async () => {
    getVendorMock.mockResolvedValue(vendor());
    listBillsMock.mockResolvedValueOnce([]).mockResolvedValueOnce([bill()]);
    listAccountsMock.mockResolvedValue([EXPENSE_CATEGORY]);
    createBillMock.mockResolvedValue(billWithDetails());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('No bills yet')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'New Bill' })[0]!);
    await waitFor(() => expect(screen.getByLabelText('Expense category')).toBeInTheDocument());

    await user.selectOptions(screen.getByLabelText('Expense category'), '6400');
    await user.type(screen.getByLabelText('Due date'), '2026-08-15');
    await user.type(screen.getByLabelText('Line 1 description'), 'Supplies');
    await user.type(screen.getByLabelText('Line 1 amount'), '1000.00');
    await user.click(screen.getByRole('button', { name: 'Create Bill' }));

    await waitFor(() =>
      expect(createBillMock).toHaveBeenCalledWith({
        vendorId: 'vendor-1',
        categoryAccountCode: '6400',
        dueDate: '2026-08-15',
        vendorReferenceNumber: undefined,
        lines: [{ description: 'Supplies', amount: '1000.00' }],
      }),
    );
  });
});

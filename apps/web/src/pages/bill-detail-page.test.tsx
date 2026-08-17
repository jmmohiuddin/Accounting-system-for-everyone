import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { BillWithDetailsDto, MoneyAccountDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { BillDetailPage } from './bill-detail-page.js';

const { getBillMock, recordPaymentMock, listMoneyAccountsMock } = vi.hoisted(() => ({
  getBillMock: vi.fn(),
  recordPaymentMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    vendorDueApi: {
      getBill: getBillMock,
      recordPayment: recordPaymentMock,
      archiveBill: vi.fn(),
    },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
  };
});

function billWithDetails(overrides: Partial<BillWithDetailsDto> = {}): BillWithDetailsDto {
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
    lines: [{ id: 'line-1', description: 'Supplies', amount: '1000.00' }],
    payments: [],
    ...overrides,
  };
}

function moneyAccount(): MoneyAccountDto {
  return { id: 'ma1', type: 'BANK', name: 'Main Bank', balance: '0.00', archivedAt: null };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/bills/bill-1']}>
          <Routes>
            <Route path="/bills/:id" element={<BillDetailPage />} />
          </Routes>
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('BillDetailPage', () => {
  it('shows subtotal, total (no VAT), and outstanding', async () => {
    getBillMock.mockResolvedValue(billWithDetails());
    renderPage();

    await waitFor(() => expect(screen.getByText('BILL-2026-000001')).toBeInTheDocument());
    // "৳ 1,000.00" appears for Subtotal, Total, and Outstanding — a bill
    // never carries VAT, so total == subtotal here.
    expect(screen.getAllByText('৳ 1,000.00').length).toBeGreaterThanOrEqual(3);
  });

  it('shows "No payments recorded yet" until one exists', async () => {
    getBillMock.mockResolvedValue(billWithDetails());
    renderPage();

    await waitFor(() => expect(screen.getByText('No payments recorded yet.')).toBeInTheDocument());
  });

  it('does not offer Record Payment once the bill is fully paid', async () => {
    getBillMock.mockResolvedValue(billWithDetails({ status: 'PAID', outstandingAmount: '0.00' }));
    renderPage();

    await waitFor(() => expect(screen.getByText('Paid')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Record Payment' })).not.toBeInTheDocument();
  });

  it('shows the vendor reference number when one was recorded', async () => {
    getBillMock.mockResolvedValue(billWithDetails({ vendorReferenceNumber: 'VND-INV-99123' }));
    renderPage();

    await waitFor(() =>
      expect(screen.getByText(/Vendor reference: VND-INV-99123/)).toBeInTheDocument(),
    );
  });

  it('recording a payment calls the API with the entered amount and Money Location', async () => {
    getBillMock.mockResolvedValue(billWithDetails());
    listMoneyAccountsMock.mockResolvedValue([moneyAccount()]);
    recordPaymentMock.mockResolvedValue({
      id: 'payment-1',
      billId: 'bill-1',
      amount: '600.00',
      moneyAccountId: 'ma1',
      paidDate: '2026-07-10T00:00:00.000Z',
      journalEntryId: 'entry-1',
      createdByFounderId: 'founder-1',
      createdAt: '2026-07-10T00:00:00.000Z',
    });
    const user = userEvent.setup();
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Record Payment' })).toBeInTheDocument(),
    );
    await user.click(screen.getAllByRole('button', { name: 'Record Payment' })[0]!);
    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());

    await user.type(screen.getByLabelText('Amount'), '600.00');
    await user.selectOptions(screen.getByLabelText('Paid from'), 'ma1');
    await user.click(screen.getByRole('button', { name: 'Record Payment' }));

    await waitFor(() =>
      expect(recordPaymentMock).toHaveBeenCalledWith('bill-1', {
        amount: '600.00',
        moneyAccountId: 'ma1',
      }),
    );
  });
});

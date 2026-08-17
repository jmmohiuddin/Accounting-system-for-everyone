import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { BillDto, VendorDto } from '@nfos/shared';
import { ModeProvider } from '@/mode';
import { BillsPage } from './bills-page.js';

const { listBillsMock, listVendorsMock } = vi.hoisted(() => ({
  listBillsMock: vi.fn(),
  listVendorsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    vendorDueApi: { listBills: listBillsMock, listVendors: listVendorsMock },
  };
});

function vendor(): VendorDto {
  return {
    id: 'v-1',
    name: 'Acme Supplies',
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

function bill(overrides: Partial<BillDto> = {}): BillDto {
  return {
    id: 'bill-1',
    vendorId: 'v-1',
    billNumber: 'BILL-2026-000001',
    vendorReferenceNumber: 'VND-INV-99123',
    billDate: '2026-07-01T00:00:00.000Z',
    dueDate: '2026-07-31T00:00:00.000Z',
    categoryAccountId: 'a-1',
    subtotal: '45000.00',
    createdByFounderId: 'f-1',
    archivedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    totalAmount: '45000.00',
    totalPaid: '0.00',
    outstandingAmount: '45000.00',
    status: 'UNPAID',
    overdue: false,
    ...overrides,
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ModeProvider initialMode="SIMPLE">
        <MemoryRouter>
          <BillsPage />
        </MemoryRouter>
      </ModeProvider>
    </QueryClientProvider>,
  );
}

describe('BillsPage (PRD §18)', () => {
  it('lists every bill with the vendor it came from', async () => {
    listBillsMock.mockResolvedValue([bill()]);
    listVendorsMock.mockResolvedValue([vendor()]);
    renderPage();

    await waitFor(() => expect(screen.getByText('BILL-2026-000001')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Acme Supplies' })).toHaveAttribute(
      'href',
      '/vendors/v-1',
    );
    expect(listBillsMock).toHaveBeenCalledWith({});
  });

  /**
   * The supplier's own reference gets a column rather than being tucked
   * into the detail page: anyone opening this list has the supplier's
   * paperwork in their hand, and a bill they cannot match to it is a bill
   * that will be argued about.
   */
  it("shows the supplier's own reference number in the list", async () => {
    listBillsMock.mockResolvedValue([bill()]);
    listVendorsMock.mockResolvedValue([vendor()]);
    renderPage();

    await waitFor(() => expect(screen.getByText('VND-INV-99123')).toBeInTheDocument());
  });

  /** §7.3: `31 Jul 2026`, never a locale-dependent `7/31/2026`. */
  it('writes due dates unambiguously', async () => {
    listBillsMock.mockResolvedValue([bill()]);
    listVendorsMock.mockResolvedValue([vendor()]);
    renderPage();

    await waitFor(() => expect(screen.getByText('31 Jul 2026')).toBeInTheDocument());
  });

  it('filters to the overdue bills using the flag the server set', async () => {
    listBillsMock.mockResolvedValue([
      bill({ overdue: true }),
      bill({ id: 'bill-2', billNumber: 'BILL-2026-000002', overdue: false }),
    ]);
    listVendorsMock.mockResolvedValue([vendor()]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('BILL-2026-000002')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Overdue/ }));

    await waitFor(() => expect(screen.queryByText('BILL-2026-000002')).not.toBeInTheDocument());
    expect(screen.getByText('BILL-2026-000001')).toBeInTheDocument();
  });

  it('explains where a bill comes from when there are none', async () => {
    listBillsMock.mockResolvedValue([]);
    listVendorsMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('No bills yet')).toBeInTheDocument());
    expect(screen.getByText(/A bill is recorded against a vendor/)).toBeInTheDocument();
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { VendorDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { VendorsPage } from './vendors-page.js';

const { listVendorsMock, createVendorMock } = vi.hoisted(() => ({
  listVendorsMock: vi.fn(),
  createVendorMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    vendorDueApi: { listVendors: listVendorsMock, createVendor: createVendorMock },
  };
});

function vendor(overrides: Partial<VendorDto> = {}): VendorDto {
  return {
    id: 'vendor-1',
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
    createdAt: '2026-07-01T00:00:00.000Z',
    ...overrides,
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/vendors']}>
          <VendorsPage />
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('VendorsPage', () => {
  it('shows the empty state when no vendors exist yet', async () => {
    listVendorsMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('No vendors yet')).toBeInTheDocument());
  });

  it('lists every vendor with a link to its detail page', async () => {
    listVendorsMock.mockResolvedValue([vendor(), vendor({ id: 'vendor-2', name: 'Beta Hosting' })]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Acme Supplies')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Acme Supplies' })).toHaveAttribute(
      'href',
      '/vendors/vendor-1',
    );
    expect(screen.getByText('Beta Hosting')).toBeInTheDocument();
  });

  it('shows an Archived badge for an archived vendor', async () => {
    listVendorsMock.mockResolvedValue([vendor({ archivedAt: '2026-07-20T00:00:00.000Z' })]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Archived')).toBeInTheDocument());
  });

  it('creating a vendor refreshes the list', async () => {
    listVendorsMock.mockResolvedValueOnce([]).mockResolvedValueOnce([vendor()]);
    createVendorMock.mockResolvedValue(vendor());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('No vendors yet')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'New Vendor' })[0]!);
    await user.type(screen.getByLabelText('Name'), 'Acme Supplies');
    await user.click(screen.getByRole('button', { name: 'Create Vendor' }));

    expect(createVendorMock).toHaveBeenCalledWith({
      name: 'Acme Supplies',
      contactInfo: undefined,
    });
    await waitFor(() => expect(screen.getByText('Acme Supplies')).toBeInTheDocument());
  });
});

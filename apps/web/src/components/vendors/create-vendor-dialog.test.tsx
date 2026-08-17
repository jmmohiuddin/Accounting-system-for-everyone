import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { NotificationProvider } from '@/providers';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { CreateVendorDialog } from './create-vendor-dialog.js';

const { createVendorMock } = vi.hoisted(() => ({ createVendorMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, vendorDueApi: { createVendor: createVendorMock } };
});

function renderDialog(onOpenChange = () => undefined) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <ModeProvider initialMode="SIMPLE">
          <MemoryRouter>
            <CreateVendorDialog open onOpenChange={onOpenChange} />
          </MemoryRouter>
        </ModeProvider>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('CreateVendorDialog', () => {
  /** F-02: the placeholder is an example value, never an instruction —
   * "e.g. Acme Supplies", not "Enter a vendor name". */
  it('requires a name and shows an example rather than an instruction', async () => {
    renderDialog();

    await waitFor(() => expect(screen.getByText('New Vendor')).toBeInTheDocument());
    expect(screen.getByLabelText('Name')).toBeRequired();
    expect(screen.getByLabelText('Name')).toHaveAttribute('placeholder', 'e.g. Acme Supplies');
  });

  it('omits the contact field when it was left alone', async () => {
    createVendorMock.mockResolvedValue({ name: 'Acme Supplies' });
    const user = userEvent.setup();
    renderDialog();

    await waitFor(() => expect(screen.getByText('New Vendor')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Name'), 'Acme Supplies');
    await user.click(screen.getByRole('button', { name: 'Create Vendor' }));

    await waitFor(() =>
      expect(createVendorMock).toHaveBeenCalledWith({
        name: 'Acme Supplies',
        contactInfo: undefined,
      }),
    );
  });

  /** F-10: what was typed survives a failed save. */
  it('keeps what was typed when the save fails', async () => {
    createVendorMock.mockRejectedValue(new Error('That vendor already exists'));
    const user = userEvent.setup();
    renderDialog();

    await waitFor(() => expect(screen.getByText('New Vendor')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Name'), 'Acme Supplies');
    await user.click(screen.getByRole('button', { name: 'Create Vendor' }));

    await waitFor(() =>
      expect(screen.getByText("Couldn't create this vendor")).toBeInTheDocument(),
    );
    expect(screen.getByLabelText('Name')).toHaveValue('Acme Supplies');
  });

  it('leaks no Tier 1 accounting term in Simple mode', async () => {
    renderDialog();

    await waitFor(() => expect(screen.getByText('New Vendor')).toBeInTheDocument());
    const violations = findTier1Violations(document.body);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});

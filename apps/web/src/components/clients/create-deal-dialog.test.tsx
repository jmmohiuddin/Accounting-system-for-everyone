import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { NotificationProvider } from '@/providers';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { CreateDealDialog } from './create-deal-dialog.js';

const { createDealMock } = vi.hoisted(() => ({ createDealMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, dealsApi: { createDeal: createDealMock } };
});

function renderDialog(onOpenChange = () => undefined) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <ModeProvider initialMode="SIMPLE">
          <MemoryRouter>
            <CreateDealDialog clientId="c-1" open onOpenChange={onOpenChange} />
          </MemoryRouter>
        </ModeProvider>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('CreateDealDialog', () => {
  /**
   * A Deal is the container every future invoice for this client belongs
   * to (founder decision 2026-08-09: one client → many deals → many
   * invoices). The dialog says that, because "Deal" on its own does not
   * tell a first-time reader why they cannot invoice without one.
   */
  it('explains what a deal is for, and requires only a title and a value', async () => {
    renderDialog();

    await waitFor(() => expect(screen.getByText('New Deal')).toBeInTheDocument());
    expect(
      screen.getByText("The project or agreement this client's invoices will belong to."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toBeRequired();
    expect(screen.getByLabelText('Total contract value')).toBeRequired();
    for (const label of ['Description', 'Expected delivery', 'Payment terms', 'Deliverables']) {
      expect(screen.getByLabelText(label)).not.toBeRequired();
    }
  });

  /** F-06/F-11: the money field accepts what people type and the form
   * performs no validation of its own — the pattern is a keyboard hint,
   * and the backend is the only thing that decides whether a value is
   * acceptable. */
  it('sends the contract value as the exact string that was typed', async () => {
    createDealMock.mockResolvedValue({ title: 'Website Rebuild' });
    const user = userEvent.setup();
    renderDialog();

    await waitFor(() => expect(screen.getByText('New Deal')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Title'), 'Website Rebuild');
    await user.type(screen.getByLabelText('Total contract value'), '105000.00');
    await user.click(screen.getByRole('button', { name: 'Create Deal' }));

    await waitFor(() =>
      expect(createDealMock).toHaveBeenCalledWith({
        clientId: 'c-1',
        title: 'Website Rebuild',
        totalValue: '105000.00',
        description: undefined,
        expectedDeliveryDate: undefined,
        paymentTerms: undefined,
        deliverables: undefined,
      }),
    );
  });

  it('keeps the form and its values when the save fails', async () => {
    createDealMock.mockRejectedValue(new Error('A deal needs a positive contract value'));
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    renderDialog(onOpenChange);

    await waitFor(() => expect(screen.getByText('New Deal')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Title'), 'Website Rebuild');
    await user.type(screen.getByLabelText('Total contract value'), '0.00');
    await user.click(screen.getByRole('button', { name: 'Create Deal' }));

    await waitFor(() => expect(screen.getByText("Couldn't create this deal")).toBeInTheDocument());
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByLabelText('Title')).toHaveValue('Website Rebuild');
  });

  it('leaks no Tier 1 accounting term in Simple mode', async () => {
    renderDialog();

    await waitFor(() => expect(screen.getByText('New Deal')).toBeInTheDocument());
    const violations = findTier1Violations(document.body);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});

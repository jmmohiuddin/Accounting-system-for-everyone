import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { NotificationProvider } from '@/providers';
import { ModeProvider } from '@/mode';
import { findTier1Violations, describeTier1Violations } from '@/mode';
import { makeAccount } from '@/test/account-fixture.js';
import { CreateInvoiceDialog } from './create-invoice-dialog.js';

const { createInvoiceMock, listAccountsMock } = vi.hoisted(() => ({
  createInvoiceMock: vi.fn(),
  listAccountsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    clientDueApi: { createInvoice: createInvoiceMock },
    accountsApi: { listAccounts: listAccountsMock },
  };
});

function renderDialog() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <ModeProvider initialMode="SIMPLE">
          <MemoryRouter>
            <CreateInvoiceDialog clientId="c-1" dealId="d-1" open onOpenChange={() => undefined} />
          </MemoryRouter>
        </ModeProvider>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('CreateInvoiceDialog', () => {
  /**
   * F-08: derived values are shown, not asked. BR-05 assigns the invoice
   * number and BR-10 fixes the due date at issue + 15 days, both
   * server-side, so a form that asked for either would be collecting a
   * value the backend is going to overwrite — and would be lying about
   * which of the two answers wins.
   */
  it('never asks for the invoice number or the due date, and says who decides them', async () => {
    listAccountsMock.mockResolvedValue([]);
    renderDialog();

    await waitFor(() => expect(screen.getByText('New Invoice')).toBeInTheDocument());
    expect(screen.queryByLabelText(/invoice number/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/due date/i)).not.toBeInTheDocument();
    expect(
      screen.getByText('Due 15 days from issue. The invoice number is assigned automatically.'),
    ).toBeInTheDocument();
  });

  /** F-01: every field has a visible label, and the repeated line inputs —
   * which have no room for one — carry an accessible name instead (A-02).
   * "Line 2 amount" is what a screen-reader user needs; "amount" three
   * times over is not. */
  it('gives every line input an accessible name that says which line it is', async () => {
    listAccountsMock.mockResolvedValue([]);
    const user = userEvent.setup();
    renderDialog();

    await waitFor(() => expect(screen.getByText('New Invoice')).toBeInTheDocument());
    expect(screen.getByLabelText('Line 1 description')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add line' }));
    expect(screen.getByLabelText('Line 2 amount')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove line 2' })).toBeInTheDocument();
  });

  /** BR-15: the reason is mandatory when VAT is waived, and it only exists
   * as a question once the answer can matter. */
  it('asks for an exemption reason only once VAT exemption is claimed', async () => {
    listAccountsMock.mockResolvedValue([]);
    const user = userEvent.setup();
    renderDialog();

    await waitFor(() => expect(screen.getByText('New Invoice')).toBeInTheDocument());
    expect(screen.queryByLabelText('VAT exemption reason')).not.toBeInTheDocument();
    expect(screen.getByText('A flat 5% VAT is added automatically.')).toBeInTheDocument();

    await user.click(screen.getByLabelText('VAT exempt'));
    expect(screen.getByLabelText('VAT exemption reason')).toBeRequired();
  });

  it('sends the deal and client it was opened for, with the lines as typed', async () => {
    listAccountsMock.mockResolvedValue([
      makeAccount({
        id: 'a-rev',
        code: '4000',
        name: 'Services',
        type: 'REVENUE',
        normalBalance: 'CREDIT',
      }),
    ]);
    createInvoiceMock.mockResolvedValue({ invoiceNumber: 'INV-2026-000001', clientId: 'c-1' });
    const user = userEvent.setup();
    renderDialog();

    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Services' })).toBeInTheDocument(),
    );
    await user.selectOptions(screen.getByLabelText('Revenue category'), '4000');
    await user.type(screen.getByLabelText('Line 1 description'), 'Website design');
    await user.type(screen.getByLabelText('Line 1 amount'), '1000.00');
    await user.click(screen.getByRole('button', { name: 'Create Invoice' }));

    await waitFor(() =>
      expect(createInvoiceMock).toHaveBeenCalledWith({
        clientId: 'c-1',
        dealId: 'd-1',
        revenueAccountCode: '4000',
        vatExempt: false,
        vatExemptReason: undefined,
        lines: [
          {
            description: 'Website design',
            amount: '1000.00',
            quantity: undefined,
            unitPrice: undefined,
          },
        ],
      }),
    );
  });

  /**
   * F-04: a field-level failure renders where the user can re-read it, not
   * as a toast they have to catch. F-10: and everything they typed is
   * still there afterwards, because a form that clears itself on a server
   * error has punished the user for the server's problem.
   */
  it('renders the backend refusal inline and keeps what was typed', async () => {
    listAccountsMock.mockResolvedValue([
      makeAccount({
        id: 'a-rev',
        code: '4000',
        name: 'Services',
        type: 'REVENUE',
        normalBalance: 'CREDIT',
      }),
    ]);
    createInvoiceMock.mockRejectedValue(new Error('An invoice needs at least one line'));
    const user = userEvent.setup();
    renderDialog();

    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Services' })).toBeInTheDocument(),
    );
    await user.selectOptions(screen.getByLabelText('Revenue category'), '4000');
    await user.type(screen.getByLabelText('Line 1 description'), 'Website design');
    await user.type(screen.getByLabelText('Line 1 amount'), '1000.00');
    await user.click(screen.getByRole('button', { name: 'Create Invoice' }));

    await waitFor(() =>
      expect(screen.getByText("Couldn't create this invoice")).toBeInTheDocument(),
    );
    expect(screen.getByLabelText('Line 1 description')).toHaveValue('Website design');
  });

  /**
   * V-01. A dialog is exactly where a product explains what it is about to
   * do, in whatever vocabulary the person who wrote the backend used, and
   * it is the surface a reviewer reads least. So the guard walks the
   * rendered DOM rather than trusting the review.
   */
  it('leaks no Tier 1 accounting term in Simple mode', async () => {
    listAccountsMock.mockResolvedValue([]);
    renderDialog();

    await waitFor(() => expect(screen.getByText('New Invoice')).toBeInTheDocument());
    const violations = findTier1Violations(document.body);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});

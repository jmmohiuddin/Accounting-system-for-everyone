import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { NotificationProvider } from '@/providers';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { makeAccount } from '@/test/account-fixture.js';
import { CreateBillDialog } from './create-bill-dialog.js';

const { createBillMock, listAccountsMock } = vi.hoisted(() => ({
  createBillMock: vi.fn(),
  listAccountsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    vendorDueApi: { createBill: createBillMock },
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
            <CreateBillDialog vendorId="v-1" open onOpenChange={() => undefined} />
          </MemoryRouter>
        </ModeProvider>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('CreateBillDialog', () => {
  /**
   * The asymmetry with an invoice, and the reason it is stated rather than
   * assumed: an invoice's due date is always issue + 15 days (BR-10), a
   * bill's is whatever the supplier printed. Founder decision 2026-07-23
   * is explicit — "do not assume a default payment term" — so the field is
   * mandatory and empty, and the description says why.
   */
  it('demands a due date rather than defaulting one, and says why', async () => {
    listAccountsMock.mockResolvedValue([]);
    renderDialog();

    await waitFor(() => expect(screen.getByText('New Bill')).toBeInTheDocument());
    expect(screen.getByLabelText('Due date')).toBeRequired();
    expect(screen.getByLabelText('Due date')).toHaveValue('');
    expect(screen.getByText(/There's no fixed payment term/)).toBeInTheDocument();
  });

  /** A bill carries no VAT anywhere (founder decision 2026-07-23), so the
   * form must not offer a field the backend would ignore. */
  it('offers no VAT field at all', async () => {
    listAccountsMock.mockResolvedValue([]);
    renderDialog();

    await waitFor(() => expect(screen.getByText('New Bill')).toBeInTheDocument());
    expect(screen.queryByLabelText(/VAT/i)).not.toBeInTheDocument();
  });

  /** The supplier's own number is free text and never validated — it is
   * whatever they printed, and correcting it would make it stop matching
   * their paperwork. */
  it("collects the supplier's own reference as free text, optionally", async () => {
    listAccountsMock.mockResolvedValue([]);
    renderDialog();

    await waitFor(() => expect(screen.getByText('New Bill')).toBeInTheDocument());
    const reference = screen.getByLabelText("Vendor's own invoice/reference number");
    expect(reference).not.toBeRequired();
    expect(reference).toHaveAttribute('placeholder', expect.stringContaining('exactly as printed'));
  });

  it('sends the vendor, category, due date and lines as typed', async () => {
    listAccountsMock.mockResolvedValue([
      makeAccount({ id: 'a-1', code: '6900', name: 'Office Expenses', type: 'EXPENSE' }),
    ]);
    createBillMock.mockResolvedValue({ billNumber: 'BILL-2026-000001' });
    const user = userEvent.setup();
    renderDialog();

    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Office Expenses' })).toBeInTheDocument(),
    );
    await user.selectOptions(screen.getByLabelText('Expense category'), '6900');
    await user.type(screen.getByLabelText('Due date'), '2026-08-31');
    await user.type(screen.getByLabelText('Line 1 description'), 'Cabling');
    await user.type(screen.getByLabelText('Line 1 amount'), '45000.00');
    await user.click(screen.getByRole('button', { name: 'Create Bill' }));

    await waitFor(() =>
      expect(createBillMock).toHaveBeenCalledWith({
        vendorId: 'v-1',
        categoryAccountCode: '6900',
        dueDate: '2026-08-31',
        vendorReferenceNumber: undefined,
        lines: [{ description: 'Cabling', amount: '45000.00' }],
      }),
    );
  });

  /**
   * V-01, and this dialog is the reason the rule has a name. §13.3 cites
   * this product leaking "Posts a real journal entry immediately (6900
   * Office Expenses)" into a user-facing dialog — two banned terms and a
   * raw account code in one sentence. The category picker still lists
   * "Office Expenses"; in Simple mode it does not list the number beside
   * it, and this walks the DOM to prove the number is absent rather than
   * merely dimmed (V-01b).
   */
  it('shows a category by name only in Simple mode, with no code anywhere in the DOM', async () => {
    listAccountsMock.mockResolvedValue([
      makeAccount({ id: 'a-1', code: '6900', name: 'Office Expenses', type: 'EXPENSE' }),
    ]);
    renderDialog();

    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Office Expenses' })).toBeInTheDocument(),
    );
    expect(screen.queryByText(/6900/)).not.toBeInTheDocument();

    const violations = findTier1Violations(document.body);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});

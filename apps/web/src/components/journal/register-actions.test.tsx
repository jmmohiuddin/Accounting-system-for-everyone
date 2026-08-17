import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { BillDto, InvoiceDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { NotificationProvider } from '@/providers';
import { ApiError } from '@/api';
import { findTier1Violations } from '@/mode';
import {
  BillPaymentAction,
  InvoiceReceiptAction,
  LoanDrawdownAction,
  REGISTER_ACTION_COMPONENTS,
} from './register-actions.js';

const {
  listInvoicesMock,
  listClientsMock,
  listBillsMock,
  listVendorsMock,
  listMoneyAccountsMock,
  createLoanMock,
} = vi.hoisted(() => ({
  listInvoicesMock: vi.fn(),
  listClientsMock: vi.fn(),
  listBillsMock: vi.fn(),
  listVendorsMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
  createLoanMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    clientDueApi: {
      ...actual.clientDueApi,
      listInvoices: listInvoicesMock,
      listClients: listClientsMock,
    },
    vendorDueApi: {
      ...actual.vendorDueApi,
      listBills: listBillsMock,
      listVendors: listVendorsMock,
    },
    moneyAccountsApi: { ...actual.moneyAccountsApi, listMoneyAccounts: listMoneyAccountsMock },
  };
});
// `use-loans.ts` imports the endpoint module directly rather than through
// `@/api`, so the mock has to meet it there — the same seam `loans-page.test`
// uses.
vi.mock('@/api/endpoints/loans.js', async () => {
  const actual = await vi.importActual<typeof import('@/api/endpoints/loans.js')>(
    '@/api/endpoints/loans.js',
  );
  return { ...actual, createLoan: createLoanMock };
});

function invoice(overrides: Partial<InvoiceDto> = {}): InvoiceDto {
  return {
    id: 'inv-1',
    clientId: 'c1',
    dealId: 'd1',
    invoiceNumber: 'INV-2026-000001',
    issueDate: '2026-05-01T00:00:00.000Z',
    dueDate: '2026-05-16T00:00:00.000Z',
    revenueAccountId: 'a-rev',
    subtotal: '1000.00',
    vatExempt: true,
    vatExemptReason: null,
    vatAmount: '0.00',
    createdByFounderId: 'f1',
    archivedAt: null,
    createdAt: '2026-05-01T00:00:00.000Z',
    totalAmount: '1000.00',
    totalReceived: '250.00',
    outstandingAmount: '750.00',
    status: 'PARTIALLY_PAID',
    overdue: false,
    ...overrides,
  } as InvoiceDto;
}

function bill(overrides: Partial<BillDto> = {}): BillDto {
  return {
    id: 'bill-1',
    vendorId: 'v1',
    billNumber: 'BILL-2026-000001',
    vendorReferenceNumber: null,
    billDate: '2026-05-01T00:00:00.000Z',
    dueDate: '2026-05-20T00:00:00.000Z',
    categoryAccountId: 'a-exp',
    subtotal: '400.00',
    createdByFounderId: 'f1',
    archivedAt: null,
    createdAt: '2026-05-01T00:00:00.000Z',
    totalAmount: '400.00',
    totalPaid: '0.00',
    outstandingAmount: '400.00',
    status: 'UNPAID',
    overdue: false,
    ...overrides,
  } as BillDto;
}

function renderAction(ui: React.ReactElement) {
  return renderWithProviders(<NotificationProvider>{ui}</NotificationProvider>);
}

/**
 * FR-30's point is that a founder knows *what happened*, not which register
 * owns it. These actions exist because the engines were already there and only
 * reachable by first finding the right customer, vendor or asset.
 */
describe('register-backed Record actions', () => {
  it('offers every register action the catalogue names', () => {
    expect(Object.keys(REGISTER_ACTION_COMPONENTS).sort()).toEqual([
      'bill',
      'bill-payment',
      'equipment',
      'invoice',
      'invoice-receipt',
      'loan-drawdown',
    ]);
  });

  /**
   * The chooser exists to ask the one question the register never has to,
   * because it is always opened from the page that already knows the answer.
   */
  it('asks which invoice was settled, and lists only the ones that are still owed', async () => {
    listInvoicesMock.mockResolvedValue([
      invoice(),
      invoice({ id: 'inv-2', invoiceNumber: 'INV-2026-000002', status: 'PAID' }),
    ]);
    listClientsMock.mockResolvedValue([{ id: 'c1', name: 'Rahim Traders' }]);
    renderAction(<InvoiceReceiptAction onPosted={vi.fn()} onCancel={vi.fn()} />);

    await waitFor(() =>
      expect(screen.getByRole('option', { name: /INV-2026-000001/ })).toBeInTheDocument(),
    );
    // `status` is the backend's answer; nothing here compares money.
    expect(screen.queryByRole('option', { name: /INV-2026-000002/ })).not.toBeInTheDocument();
    // The customer and what is still owed, so the reader can tell two
    // invoices apart without leaving the screen.
    expect(screen.getByRole('option', { name: /Rahim Traders/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /৳ 750\.00 still owed/ })).toBeInTheDocument();
  });

  it('will not continue until something is chosen (F-09)', async () => {
    listInvoicesMock.mockResolvedValue([invoice()]);
    listClientsMock.mockResolvedValue([{ id: 'c1', name: 'Rahim Traders' }]);
    const user = userEvent.setup();
    renderAction(<InvoiceReceiptAction onPosted={vi.fn()} onCancel={vi.fn()} />);

    await waitFor(() =>
      expect(screen.getByRole('option', { name: /INV-2026-000001/ })).toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();

    await user.selectOptions(screen.getByLabelText('Invoice'), 'inv-1');
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
  });

  /**
   * §11.3, and the case that matters most here: an empty select and a broken
   * screen look identical. "You have no bills waiting" is information; a blank
   * dropdown is a dead end, and it is a dead end reached by someone who
   * believed they were about to record something.
   */
  it('explains an empty register instead of showing an empty dropdown', async () => {
    listBillsMock.mockResolvedValue([bill({ status: 'PAID' })]);
    listVendorsMock.mockResolvedValue([{ id: 'v1', name: 'Padma Supplies' }]);
    renderAction(<BillPaymentAction onPosted={vi.fn()} onCancel={vi.fn()} />);

    await waitFor(() =>
      expect(screen.getByText('You have no bills waiting to be paid')).toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'See your bills' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
  });

  it('lets the reader back out to the picker', async () => {
    listBillsMock.mockResolvedValue([bill()]);
    listVendorsMock.mockResolvedValue([{ id: 'v1', name: 'Padma Supplies' }]);
    const onCancel = vi.fn();
    const user = userEvent.setup();
    renderAction(<BillPaymentAction onPosted={vi.fn()} onCancel={onCancel} />);

    await waitFor(() =>
      expect(screen.getByRole('option', { name: /BILL-2026-000001/ })).toBeInTheDocument(),
    );
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

/**
 * FR-30's "I lent/borrowed". The loan engine already recorded the drawdown,
 * the money and the whole repayment schedule in one transaction (FR-134); the
 * action was simply unreachable from the screen where a founder says what
 * happened, which is the gap FR-30 exists to close.
 */
describe('LoanDrawdownAction', () => {
  const loanFields = {
    lender: 'Who lent it to you',
    principal: 'How much you borrowed',
    rate: 'Yearly interest rate',
    start: 'When the loan started',
    term: 'How many months you have to pay it back',
    moneyAccount: 'Where the money landed',
  };

  async function fillLoanForm(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText(loanFields.lender), 'City Bank');
    await user.type(screen.getByLabelText(loanFields.principal), '500000.00');
    await user.type(screen.getByLabelText(loanFields.rate), '0.12');
    await user.type(screen.getByLabelText(loanFields.start), '2026-08-01');
    await user.clear(screen.getByLabelText(loanFields.term));
    await user.type(screen.getByLabelText(loanFields.term), '24');
    await user.selectOptions(screen.getByLabelText(loanFields.moneyAccount), 'ma-1');
  }

  /**
   * The whole point of routing this through Record rather than linking to the
   * loans register: the founder ends on the Consequence Panel like every other
   * action. `POST /loans` returns `drawdownJournalEntryId`, so the seam exists
   * — four of the other five register actions still cannot do this.
   */
  it('hands the drawdown entry back so the flow can explain what it did (FR-32)', async () => {
    listMoneyAccountsMock.mockResolvedValue([{ id: 'ma-1', name: 'Main Bank' }]);
    createLoanMock.mockResolvedValue({
      id: 'loan-1',
      drawdownJournalEntryId: 'je-9',
      schedule: [],
    });
    const onPosted = vi.fn();
    const user = userEvent.setup();
    renderAction(<LoanDrawdownAction onPosted={onPosted} onCancel={vi.fn()} />);

    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Main Bank' })).toBeInTheDocument(),
    );
    await fillLoanForm(user);
    await user.click(screen.getByRole('button', { name: 'Record this' }));

    await waitFor(() => expect(onPosted).toHaveBeenCalledWith('je-9'));
    // The rate goes to the engine as the string that was typed. A component
    // that divided "12" by 100 here would be doing float arithmetic on the
    // figure every interest charge on the loan is derived from (F-11).
    expect(createLoanMock).toHaveBeenCalledWith({
      lenderName: 'City Bank',
      principal: '500000.00',
      interestRate: '0.12',
      startDate: '2026-08-01',
      termMonths: 24,
      moneyAccountId: 'ma-1',
    });
  });

  /**
   * F-04 and §11.2: a rejection is inline and in the destructive colour, never
   * a toast, and it says the money did not move. The founder's real question
   * after a failed submit is whether they now half-owe a bank.
   */
  it('shows the backend’s own refusal inline, and records nothing', async () => {
    listMoneyAccountsMock.mockResolvedValue([{ id: 'ma-1', name: 'Main Bank' }]);
    createLoanMock.mockRejectedValue(
      new ApiError(
        {
          error: {
            code: 'PERIOD_CLOSED',
            message: 'The start date is inside a closed month.',
            requestId: 'req-1',
          },
        },
        422,
      ),
    );
    const onPosted = vi.fn();
    const user = userEvent.setup();
    renderAction(<LoanDrawdownAction onPosted={onPosted} onCancel={vi.fn()} />);

    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Main Bank' })).toBeInTheDocument(),
    );
    await fillLoanForm(user);
    await user.click(screen.getByRole('button', { name: 'Record this' }));

    await waitFor(() =>
      expect(screen.getByText('The start date is inside a closed month.')).toBeInTheDocument(),
    );
    expect(onPosted).not.toHaveBeenCalled();
  });

  /**
   * V-01. The loans register itself refuses to render in Simple mode, so this
   * form is the only loan surface a Simple-mode founder ever sees — and it is
   * reached from the first screen of the Record flow, where the vocabulary
   * rule is least forgiving.
   */
  it('speaks no Tier 1 vocabulary', async () => {
    listMoneyAccountsMock.mockResolvedValue([{ id: 'ma-1', name: 'Main Bank' }]);
    const { container } = renderAction(
      <LoanDrawdownAction onPosted={vi.fn()} onCancel={vi.fn()} />,
    );

    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Main Bank' })).toBeInTheDocument(),
    );
    expect(findTier1Violations(container)).toEqual([]);
  });
});

import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MoneyDepositDto, OfficeExpenseDto, TimelineEntryDto } from '@nfos/shared';
import { findTier1Terms } from '@/mode';
import { NotificationProvider } from '@/providers';
import { renderWithProviders } from '@/test/render.js';
import { RepeatEntryDialog } from './repeat-entry-dialog.js';

/** The create forms this dialog reuses raise a success toast, so they need
 * the notification context the shared wrapper does not carry. */
function renderRepeat(ui: Parameters<typeof renderWithProviders>[0]) {
  return renderWithProviders(<NotificationProvider>{ui}</NotificationProvider>);
}

const {
  listOfficeExpensesMock,
  createOfficeExpenseMock,
  listMoneyDepositsMock,
  createMoneyDepositMock,
  listMoneyAccountsMock,
  listFoundersMock,
} = vi.hoisted(() => ({
  listOfficeExpensesMock: vi.fn(),
  createOfficeExpenseMock: vi.fn(),
  listMoneyDepositsMock: vi.fn(),
  createMoneyDepositMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
  listFoundersMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    officeExpensesApi: {
      listOfficeExpenses: listOfficeExpensesMock,
      createOfficeExpense: createOfficeExpenseMock,
    },
    moneyDepositsApi: {
      listMoneyDeposits: listMoneyDepositsMock,
      createMoneyDeposit: createMoneyDepositMock,
    },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    foundersApi: { listFounders: listFoundersMock },
  };
});

function entry(overrides: Partial<TimelineEntryDto> = {}): TimelineEntryDto {
  return {
    id: 'je-1',
    referenceNumber: 'JE-2026-000001',
    entryType: 'EXPENSE',
    date: '2026-07-01T00:00:00.000Z',
    description: 'Internet — July',
    amount: '-3500.00',
    founderId: 'f1',
    reversalOfEntryId: null,
    ...overrides,
  };
}

const EXPENSE: OfficeExpenseDto = {
  id: 'oe-1',
  date: '2026-07-01T00:00:00.000Z',
  category: 'Internet',
  description: 'Monthly broadband',
  amount: '3500.00',
  moneyAccountId: 'ma-bank',
  responsiblePerson: 'Maruf',
  note: null,
  journalEntryId: 'je-1',
  createdByFounderId: 'f1',
  archivedAt: null,
  createdAt: '2026-07-01T00:00:00.000Z',
};

const DEPOSIT: MoneyDepositDto = {
  id: 'md-1',
  date: '2026-07-01T00:00:00.000Z',
  amount: '20000.00',
  moneyAccountId: 'ma-bank',
  reason: 'OWNER_CAPITAL',
  relatedFounderId: 'f1',
  note: null,
  journalEntryId: 'je-2',
  createdByFounderId: 'f1',
  archivedAt: null,
  createdAt: '2026-07-01T00:00:00.000Z',
};

function primeRegisters(expenses: OfficeExpenseDto[], deposits: MoneyDepositDto[]) {
  listOfficeExpensesMock.mockResolvedValue(expenses);
  listMoneyDepositsMock.mockResolvedValue(deposits);
  listMoneyAccountsMock.mockResolvedValue([
    { id: 'ma-bank', name: 'Main Bank', type: 'BANK', archivedAt: null },
  ]);
  listFoundersMock.mockResolvedValue([{ id: 'f1', name: 'Maruf', mfaEnabled: false }]);
}

describe('RepeatEntryDialog', () => {
  // Several tests assert that the create mutation ran EXACTLY once, which
  // is how they distinguish "recorded on confirm" from "recorded on open".
  // A call count carried over from the previous test would make that
  // distinction meaningless.
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('opens the real expense form with every field already filled in', async () => {
    primeRegisters([EXPENSE], []);
    renderRepeat(<RepeatEntryDialog entry={entry()} onOpenChange={vi.fn()} />);

    await waitFor(() => expect(screen.getByLabelText('Category')).toHaveValue('Internet'));
    expect(screen.getByLabelText('Amount')).toHaveValue('3500.00');
    expect(screen.getByLabelText('Responsible person')).toHaveValue('Maruf');
    await waitFor(() => expect(screen.getByLabelText('Paid from')).toHaveValue('ma-bank'));
  });

  it('records nothing until the founder submits the form (FR-35)', async () => {
    // The rule this whole component exists for. A recorded entry is
    // permanent, and the only way to undo one is a dated correction that
    // both entries carry forever — so a one-tap repeat that recorded on the
    // tap would turn a mis-tap into two permanent facts the founder never
    // meant to create.
    primeRegisters([EXPENSE], []);
    renderRepeat(<RepeatEntryDialog entry={entry()} onOpenChange={vi.fn()} />);

    await waitFor(() => expect(screen.getByLabelText('Category')).toHaveValue('Internet'));

    expect(createOfficeExpenseMock).not.toHaveBeenCalled();
  });

  it('records only what the founder confirmed, dated today rather than back-dated', async () => {
    primeRegisters([EXPENSE], []);
    createOfficeExpenseMock.mockResolvedValue({ ...EXPENSE, id: 'oe-2', journalEntryId: 'je-9' });
    const user = userEvent.setup();
    renderRepeat(<RepeatEntryDialog entry={entry()} onOpenChange={vi.fn()} />);

    await waitFor(() => expect(screen.getByLabelText('Category')).toHaveValue('Internet'));
    await user.click(screen.getByRole('button', { name: 'Record Expense' }));

    await waitFor(() => expect(createOfficeExpenseMock).toHaveBeenCalledTimes(1));
    const input = createOfficeExpenseMock.mock.calls[0]![0];
    expect(input).toMatchObject({
      category: 'Internet',
      amount: '3500.00',
      moneyAccountId: 'ma-bank',
      responsiblePerson: 'Maruf',
    });
    // No date is sent, so the API stamps today. Carrying the original's
    // date across would record into a month the founder may have closed.
    expect(input.date).toBeUndefined();
  });

  it('lets the founder change this month’s figure before confirming', async () => {
    // The pre-fill is a starting point, not a decision. A repeat that could
    // not be edited would be useless the first month a bill changed.
    primeRegisters([EXPENSE], []);
    createOfficeExpenseMock.mockResolvedValue({ ...EXPENSE, id: 'oe-2', journalEntryId: 'je-9' });
    const user = userEvent.setup();
    renderRepeat(<RepeatEntryDialog entry={entry()} onOpenChange={vi.fn()} />);

    // Wait for the money-location options to arrive: until they do the
    // select cannot hold the pre-filled id, and the form's own `required`
    // would block the submit for a reason this test is not about.
    await waitFor(() => expect(screen.getByLabelText('Paid from')).toHaveValue('ma-bank'));

    const amount = screen.getByLabelText('Amount');
    await user.clear(amount);
    await user.type(amount, '4200.00');
    await user.click(screen.getByRole('button', { name: 'Record Expense' }));

    await waitFor(() => expect(createOfficeExpenseMock).toHaveBeenCalledTimes(1));
    expect(createOfficeExpenseMock.mock.calls[0]![0]).toMatchObject({ amount: '4200.00' });
  });

  it('opens the add-money form for an entry that came from that register', async () => {
    primeRegisters([], [DEPOSIT]);
    renderRepeat(
      <RepeatEntryDialog
        entry={entry({ id: 'je-2', entryType: 'CAPITAL_CONTRIBUTION' })}
        onOpenChange={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByLabelText('Amount')).toHaveValue('20000.00'));
    expect(screen.getByLabelText('Where did this come from')).toHaveValue('OWNER_CAPITAL');
  });

  it('explains itself instead of guessing when no form owns the entry', async () => {
    // A form filled from nothing would need an invented money location and
    // an invented category, and recording those is worse than declining.
    primeRegisters([EXPENSE], [DEPOSIT]);
    renderRepeat(<RepeatEntryDialog entry={entry({ id: 'je-404' })} onOpenChange={vi.fn()} />);

    await waitFor(() =>
      expect(
        screen.getByText(/was not recorded through a form we can open again/),
      ).toBeInTheDocument(),
    );
    expect(screen.getByRole('link', { name: 'See what we recorded' })).toHaveAttribute(
      'href',
      '/journal/je-404',
    );
  });

  it('says the registers could not be read rather than saying there is nothing to repeat', async () => {
    // Two different facts. Falling back to "nothing to repeat" on a failed
    // fetch would teach the founder the feature does not work on entries
    // where it does.
    listOfficeExpensesMock.mockRejectedValue(new Error('boom'));
    listMoneyDepositsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);

    renderRepeat(<RepeatEntryDialog entry={entry()} onOpenChange={vi.fn()} />);

    await waitFor(() =>
      expect(screen.getByText(/could not read your records just now/)).toBeInTheDocument(),
    );
  });

  it('leaks no Tier 1 vocabulary — the Timeline is a Simple-mode surface (V-01)', async () => {
    primeRegisters([EXPENSE], [DEPOSIT]);
    const { baseElement } = renderRepeat(
      <RepeatEntryDialog entry={entry({ id: 'je-404' })} onOpenChange={vi.fn()} />,
    );

    await waitFor(() =>
      expect(
        screen.getByText(/was not recorded through a form we can open again/),
      ).toBeInTheDocument(),
    );
    expect(findTier1Terms(baseElement.textContent ?? '')).toEqual([]);
  });
});

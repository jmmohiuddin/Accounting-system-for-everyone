import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountSummaryDto, JournalEntryDto, MoneyAccountDto } from '@nfos/shared';
import { LearningProvider } from '@/components/learning';
import { ApiError } from '@/api';
import { ManualEntryForm } from './manual-entry-form.js';

const { listAccountsMock, listMoneyAccountsMock, listFoundersMock, postManualEntryMock } =
  vi.hoisted(() => ({
    listAccountsMock: vi.fn(),
    listMoneyAccountsMock: vi.fn(),
    listFoundersMock: vi.fn(),
    postManualEntryMock: vi.fn(),
  }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    accountsApi: { listAccounts: listAccountsMock },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    foundersApi: { listFounders: listFoundersMock },
    journalApi: { ...actual.journalApi, postManualEntry: postManualEntryMock },
  };
});

function account(overrides: Partial<AccountSummaryDto> & { id: string }): AccountSummaryDto {
  return {
    code: '6100',
    name: 'Facilities',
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
    ...overrides,
  } as AccountSummaryDto;
}

const ACCOUNTS: AccountSummaryDto[] = [
  account({ id: 'a-facilities', code: '6100', name: 'Facilities', type: 'EXPENSE' }),
  account({ id: 'a-prepaid', code: '1300', name: 'Prepayments', type: 'ASSET' }),
  account({
    id: 'a-bank',
    code: '1100',
    name: 'Bank Account(s)',
    type: 'ASSET',
    systemRole: 'BANK',
  }),
];

const MONEY_ACCOUNTS: MoneyAccountDto[] = [
  { id: 'ma-main', type: 'BANK', name: 'Main Bank', balance: '0.00', archivedAt: null },
];

const FOUNDERS = [{ id: 'f-maruf', name: 'Abul Bashar Maruf', mfaEnabled: false }];

function postedEntry(): JournalEntryDto {
  return {
    id: 'je-manual',
    referenceNumber: 'JE-2026-000042',
    entryType: 'MANUAL_JOURNAL',
    entryDate: '2026-08-17T00:00:00.000Z',
    serverCreatedAt: '2026-08-17T00:00:00.000Z',
    createdByFounderId: 'f-maruf',
    reason: 'Annual rent paid up front',
    reversalOfEntryId: null,
    reversedByEntryId: null,
    sourceEntryId: null,
    sourceType: null,
    sourceId: null,
    lines: [],
  };
}

/** Accounting mode: this form is not offered in Simple mode at all, so
 * every test renders it the only way a reader can actually reach it. */
function renderForm(props: Partial<React.ComponentProps<typeof ManualEntryForm>> = {}) {
  listAccountsMock.mockResolvedValue(ACCOUNTS);
  listMoneyAccountsMock.mockResolvedValue(MONEY_ACCOUNTS);
  listFoundersMock.mockResolvedValue(FOUNDERS);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <LearningProvider mode="accounting">
        <MemoryRouter>
          <ManualEntryForm onPosted={vi.fn()} onCancel={vi.fn()} {...props} />
        </MemoryRouter>
      </LearningProvider>
    </QueryClientProvider>,
  );
}

const submitButton = () => screen.getByRole('button', { name: 'Post entry' });

async function waitForAccountsLoaded() {
  await waitFor(() =>
    expect(screen.getAllByRole('option', { name: /Facilities/ }).length).toBeGreaterThan(0),
  );
}

describe('ManualEntryForm', () => {
  // Several tests read `mock.calls[0]` to assert the exact request body; a
  // call left over from the previous test would make each of them assert
  // the wrong submission.
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('starts with two lines, because an entry is at least two', async () => {
    renderForm();
    await waitForAccountsLoaded();
    expect(screen.getByLabelText('Account, line 1')).toBeInTheDocument();
    expect(screen.getByLabelText('Account, line 2')).toBeInTheDocument();
    expect(screen.queryByLabelText('Account, line 3')).not.toBeInTheDocument();
  });

  it('adds and removes lines, and will not go below two', async () => {
    const user = userEvent.setup();
    renderForm();
    await waitForAccountsLoaded();

    expect(screen.getByRole('button', { name: 'Remove line 1' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Add a line' }));
    expect(screen.getByLabelText('Account, line 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove line 1' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Remove line 3' }));
    expect(screen.queryByLabelText('Account, line 3')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove line 1' })).toBeDisabled();
  });

  it('keeps a line and Submit closed until the two sides agree', async () => {
    const user = userEvent.setup();
    renderForm();
    await waitForAccountsLoaded();
    const status = screen.getByRole('status');

    expect(submitButton()).toBeDisabled();
    expect(within(status).getByText(/Nothing entered yet/)).toBeInTheDocument();

    await user.type(screen.getByLabelText('Debit, line 1'), '300.00');
    expect(submitButton()).toBeDisabled();
    expect(status).toHaveTextContent('Out of balance by ৳ 300.00 — debits are higher.');

    await user.type(screen.getByLabelText('Credit, line 2'), '250.00');
    expect(submitButton()).toBeDisabled();
    expect(status).toHaveTextContent('Out of balance by ৳ 50.00 — debits are higher.');

    await user.clear(screen.getByLabelText('Credit, line 2'));
    await user.type(screen.getByLabelText('Credit, line 2'), '300.00');
    expect(status).toHaveTextContent('Total debits ৳ 300.00');
    expect(status).toHaveTextContent('Total credits ৳ 300.00');
    expect(status).toHaveTextContent('Balanced — this can be recorded.');
    expect(submitButton()).toBeEnabled();
  });

  it('names the credit side when the credits are the higher of the two', async () => {
    const user = userEvent.setup();
    renderForm();
    await waitForAccountsLoaded();

    await user.type(screen.getByLabelText('Credit, line 1'), '75.00');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Out of balance by ৳ 75.00 — credits are higher.',
    );
  });

  it('typing in one amount column clears the other — a line has one side', async () => {
    const user = userEvent.setup();
    renderForm();
    await waitForAccountsLoaded();

    await user.type(screen.getByLabelText('Debit, line 1'), '100.00');
    expect(screen.getByLabelText('Debit, line 1')).toHaveValue('100.00');

    await user.type(screen.getByLabelText('Credit, line 1'), '4');
    expect(screen.getByLabelText('Debit, line 1')).toHaveValue('');
    expect(screen.getByLabelText('Credit, line 1')).toHaveValue('4');
  });

  it('sends exactly the lines that were entered, with each amount on its own side', async () => {
    postManualEntryMock.mockResolvedValue(postedEntry());
    const onPosted = vi.fn();
    const user = userEvent.setup();
    renderForm({ onPosted });
    await waitForAccountsLoaded();

    /*
     * The three-line compound entry the fixed actions cannot express —
     * a year of rent paid up front, ৳1,200.00 split across periods:
     *
     *   Facilities    DEBIT    300.00
     *   Prepayments   DEBIT    900.00
     *   Bank                   CREDIT 1,200.00
     */
    await user.click(screen.getByRole('button', { name: 'Add a line' }));

    await user.selectOptions(screen.getByLabelText('Account, line 1'), 'a-facilities');
    await user.type(screen.getByLabelText('Debit, line 1'), '300.00');

    await user.selectOptions(screen.getByLabelText('Account, line 2'), 'a-prepaid');
    await user.type(screen.getByLabelText('Debit, line 2'), '900.00');

    await user.selectOptions(screen.getByLabelText('Account, line 3'), 'a-bank');
    await user.selectOptions(screen.getByLabelText('Money Location, line 3'), 'ma-main');
    await user.type(screen.getByLabelText('Credit, line 3'), '1200.00');

    await user.type(screen.getByLabelText('What this entry is for'), 'Annual rent paid up front');
    await user.click(submitButton());

    await waitFor(() => expect(onPosted).toHaveBeenCalledWith(postedEntry()));
    expect(postManualEntryMock.mock.calls[0]?.[0]).toEqual({
      entryDate: undefined,
      reason: 'Annual rent paid up front',
      lines: [
        { accountId: 'a-facilities', debit: '300.00' },
        { accountId: 'a-prepaid', debit: '900.00' },
        { accountId: 'a-bank', credit: '1200.00', moneyAccountId: 'ma-main' },
      ],
    });
  });

  it('sends an owner on a line when one is chosen, and omits the field otherwise', async () => {
    postManualEntryMock.mockResolvedValue(postedEntry());
    const user = userEvent.setup();
    renderForm();
    await waitForAccountsLoaded();

    await user.selectOptions(screen.getByLabelText('Account, line 1'), 'a-facilities');
    await user.type(screen.getByLabelText('Debit, line 1'), '50.00');
    await user.selectOptions(screen.getByLabelText('Account, line 2'), 'a-prepaid');
    await user.selectOptions(screen.getByLabelText('Founder, line 2'), 'f-maruf');
    await user.type(screen.getByLabelText('Credit, line 2'), '50.00');
    await user.type(screen.getByLabelText('What this entry is for'), 'Owner-scoped line');
    await user.click(submitButton());

    await waitFor(() => expect(postManualEntryMock).toHaveBeenCalled());
    expect(postManualEntryMock.mock.calls[0]?.[0].lines).toEqual([
      { accountId: 'a-facilities', debit: '50.00' },
      { accountId: 'a-prepaid', credit: '50.00', founderId: 'f-maruf' },
    ]);
  });

  it("shows the backend's own refusal verbatim, never a message of its own", async () => {
    // The whole point of this route is that the server decides. Every rule
    // that can refuse it — balance, the minimum-line rule, the money floor,
    // the equity allow-list, owner and money-location attribution, the
    // period lock — arrives as one sentence, and the founder reads that
    // sentence rather than a paraphrase of it.
    const refusal =
      'Line 2: 3100 Capital — Abul Bashar Maruf belongs to one specific owner, so this line ' +
      'has to say which owner it is for.';
    postManualEntryMock.mockRejectedValue(
      new ApiError(
        { error: { code: 'VALIDATION_ERROR', message: refusal, requestId: 'req-1' } },
        400,
      ),
    );
    const user = userEvent.setup();
    renderForm();
    await waitForAccountsLoaded();

    await user.selectOptions(screen.getByLabelText('Account, line 1'), 'a-facilities');
    await user.type(screen.getByLabelText('Debit, line 1'), '10.00');
    await user.selectOptions(screen.getByLabelText('Account, line 2'), 'a-prepaid');
    await user.type(screen.getByLabelText('Credit, line 2'), '10.00');
    await user.type(
      screen.getByLabelText('What this entry is for'),
      'Something the server refuses',
    );
    await user.click(submitButton());

    await waitFor(() => expect(screen.getByText(refusal)).toBeInTheDocument());
  });

  it('sends the date only when one was chosen', async () => {
    postManualEntryMock.mockResolvedValue(postedEntry());
    const user = userEvent.setup();
    renderForm();
    await waitForAccountsLoaded();

    await user.selectOptions(screen.getByLabelText('Account, line 1'), 'a-facilities');
    await user.type(screen.getByLabelText('Debit, line 1'), '10.00');
    await user.selectOptions(screen.getByLabelText('Account, line 2'), 'a-prepaid');
    await user.type(screen.getByLabelText('Credit, line 2'), '10.00');
    await user.type(screen.getByLabelText('What this entry is for'), 'Backdated');
    await user.type(screen.getByLabelText('Date'), '2026-08-17');
    await user.click(submitButton());

    await waitFor(() => expect(postManualEntryMock).toHaveBeenCalled());
    expect(postManualEntryMock.mock.calls[0]?.[0].entryDate).toBe('2026-08-17');
  });
});

import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AccountSummaryDto, JournalEntryDto, MoneyAccountDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { renderWithProviders } from '@/test/render.js';
import { ExpenseForm } from './expense-form.js';

const { listMoneyAccountsMock, listAccountsMock, recordExpenseMock } = vi.hoisted(() => ({
  listMoneyAccountsMock: vi.fn(),
  listAccountsMock: vi.fn(),
  recordExpenseMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    accountsApi: { listAccounts: listAccountsMock },
    journalApi: { recordExpense: recordExpenseMock },
  };
});

const MONEY_ACCOUNT: MoneyAccountDto = {
  id: 'ma1',
  type: 'BANK',
  name: 'Main Bank',
  balance: '1000.00',
  archivedAt: null,
};
const CATEGORY: AccountSummaryDto = {
  id: 'a1',
  code: '6200',
  name: 'Tooling & Subscriptions',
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
};

function postedEntry(): JournalEntryDto {
  return {
    id: 'je1',
    referenceNumber: 'JE-2026-000001',
    entryType: 'EXPENSE',
    entryDate: '2026-01-01T00:00:00.000Z',
    serverCreatedAt: '2026-01-01T00:00:00.000Z',
    createdByFounderId: 'f1',
    reason: null,
    reversalOfEntryId: null,
    sourceEntryId: null,
    sourceType: null,
    sourceId: null,
    reversedByEntryId: null,
    lines: [],
  };
}

/**
 * FR-34 gave this form a receipt slot, and a failed upload is reported
 * through `useNotify` — an outcome notice about a side effect, raised after
 * the form itself is gone. That makes `NotificationProvider` a real
 * dependency of rendering this component, not test scaffolding:
 * `renderWithProviders` deliberately carries only Query, Router and Mode, so
 * the provider is supplied here, the same way every other `useNotify` caller's
 * test supplies it.
 */
function renderForm(
  props: { onPosted?: (entry: JournalEntryDto) => void; onCancel?: () => void } = {},
) {
  return renderWithProviders(
    <NotificationProvider>
      <ExpenseForm onPosted={props.onPosted ?? vi.fn()} onCancel={props.onCancel ?? vi.fn()} />
    </NotificationProvider>,
  );
}

async function fillRequiredFields(user: ReturnType<typeof userEvent.setup>) {
  await user.selectOptions(screen.getByLabelText('Category'), '6200');
  await user.selectOptions(screen.getByLabelText('Paid from'), 'ma1');
  await user.type(screen.getByLabelText('Amount'), '49.99');
}

describe('ExpenseForm', () => {
  it('submits exactly the fields the backend expects, omitting createdByFounderId', async () => {
    listMoneyAccountsMock.mockResolvedValue([MONEY_ACCOUNT]);
    listAccountsMock.mockResolvedValue([CATEGORY]);
    recordExpenseMock.mockResolvedValue(postedEntry());
    const onPosted = vi.fn();
    const user = userEvent.setup();

    renderForm({ onPosted });
    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());

    await fillRequiredFields(user);
    await user.click(screen.getByRole('button', { name: 'Record this' }));

    await waitFor(() => expect(onPosted).toHaveBeenCalled());
    expect(onPosted.mock.calls[0]?.[0]).toEqual(postedEntry());
    expect(recordExpenseMock.mock.calls[0]?.[0]).toEqual({
      categoryAccountCode: '6200',
      amount: '49.99',
      moneyAccountId: 'ma1',
      entryDate: undefined,
      description: undefined,
    });
  });

  it("shows the backend's own rejection message verbatim, never a fabricated one", async () => {
    listMoneyAccountsMock.mockResolvedValue([MONEY_ACCOUNT]);
    listAccountsMock.mockResolvedValue([CATEGORY]);
    const { ApiError } = await import('@/api');
    recordExpenseMock.mockRejectedValue(
      new ApiError(
        {
          error: {
            code: 'INTEGRITY_RULE_VIOLATION',
            message: 'Insufficient funds',
            requestId: 'r1',
          },
        },
        422,
      ),
    );
    const user = userEvent.setup();

    renderForm();
    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());

    await fillRequiredFields(user);
    await user.click(screen.getByRole('button', { name: 'Record this' }));

    await waitFor(() => expect(screen.getByText('Insufficient funds')).toBeInTheDocument());
  });

  it('calls onCancel when Cancel is clicked', async () => {
    listMoneyAccountsMock.mockResolvedValue([MONEY_ACCOUNT]);
    listAccountsMock.mockResolvedValue([CATEGORY]);
    const onCancel = vi.fn();
    const user = userEvent.setup();

    renderForm({ onCancel });
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledOnce();
  });
});

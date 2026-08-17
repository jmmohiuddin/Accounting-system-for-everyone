import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountSummaryDto, MoneyAccountDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { JournalFilters, type JournalFilterValues } from './journal-filters.js';

const { listMoneyAccountsMock, listAccountsMock } = vi.hoisted(() => ({
  listMoneyAccountsMock: vi.fn(),
  listAccountsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    accountsApi: { listAccounts: listAccountsMock },
  };
});

const ACCOUNTS: MoneyAccountDto[] = [
  { id: 'ma1', type: 'BANK', name: 'Main Bank', balance: '0.00', archivedAt: null },
];
const CHART_ACCOUNTS: AccountSummaryDto[] = [
  {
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
  },
];

function Harness({ onChange }: { onChange: (v: JournalFilterValues) => void }) {
  return <JournalFilters value={{}} onChange={onChange} />;
}

describe('JournalFilters', () => {
  beforeEach(() => {
    listMoneyAccountsMock.mockResolvedValue(ACCOUNTS);
    listAccountsMock.mockResolvedValue(CHART_ACCOUNTS);
  });

  it('reports a type change to the caller', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithProviders(<Harness onChange={onChange} />);

    await user.selectOptions(screen.getByLabelText('Type'), 'Expense');

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ entryType: 'EXPENSE' }));
  });

  it('reports an account change to the caller (Chart of Accounts filter)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithProviders(<Harness onChange={onChange} />);

    // The account's own NAME, with no code beside it: the harness renders in
    // the default (Simple) mode, where an account code is a Tier 1 term
    // (V-01). `account-select.test.tsx` covers both modes directly.
    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Account'), 'a1');

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'a1' }));
  });

  it('reports a date-from change to the caller', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithProviders(<Harness onChange={onChange} />);

    await user.type(screen.getByLabelText('From'), '2026-01-01');

    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ dateFrom: '2026-01-01' }));
  });

  it('the Clear filters button is disabled with no active filters', () => {
    renderWithProviders(<JournalFilters value={{}} onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeDisabled();
  });

  it('Clear filters is enabled and calls onChange({}) when a filter is active', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithProviders(<JournalFilters value={{ entryType: 'EXPENSE' }} onChange={onChange} />);

    const clearButton = screen.getByRole('button', { name: 'Clear filters' });
    expect(clearButton).not.toBeDisabled();
    await user.click(clearButton);
    expect(onChange).toHaveBeenCalledWith({});
  });
});

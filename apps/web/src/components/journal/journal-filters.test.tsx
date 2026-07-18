import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { MoneyAccountDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { JournalFilters, type JournalFilterValues } from './journal-filters.js';

const { listMoneyAccountsMock } = vi.hoisted(() => ({
  listMoneyAccountsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock } };
});

const ACCOUNTS: MoneyAccountDto[] = [
  { id: 'ma1', type: 'BANK', name: 'Main Bank', balance: '0.00', archivedAt: null },
];

function Harness({ onChange }: { onChange: (v: JournalFilterValues) => void }) {
  return <JournalFilters value={{}} onChange={onChange} />;
}

describe('JournalFilters', () => {
  it('reports a type change to the caller', async () => {
    listMoneyAccountsMock.mockResolvedValue(ACCOUNTS);
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithProviders(<Harness onChange={onChange} />);

    await user.selectOptions(screen.getByLabelText('Type'), 'Expense');

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ entryType: 'EXPENSE' }));
  });

  it('reports a date-from change to the caller', async () => {
    listMoneyAccountsMock.mockResolvedValue(ACCOUNTS);
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithProviders(<Harness onChange={onChange} />);

    await user.type(screen.getByLabelText('From'), '2026-01-01');

    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ dateFrom: '2026-01-01' }));
  });

  it('the Clear filters button is disabled with no active filters', () => {
    listMoneyAccountsMock.mockResolvedValue(ACCOUNTS);
    renderWithProviders(<JournalFilters value={{}} onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeDisabled();
  });

  it('Clear filters is enabled and calls onChange({}) when a filter is active', async () => {
    listMoneyAccountsMock.mockResolvedValue(ACCOUNTS);
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithProviders(<JournalFilters value={{ entryType: 'EXPENSE' }} onChange={onChange} />);

    const clearButton = screen.getByRole('button', { name: 'Clear filters' });
    expect(clearButton).not.toBeDisabled();
    await user.click(clearButton);
    expect(onChange).toHaveBeenCalledWith({});
  });
});

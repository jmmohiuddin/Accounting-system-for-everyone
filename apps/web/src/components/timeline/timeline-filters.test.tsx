import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FounderSummaryDto, MoneyAccountDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { TimelineFilters, type TimelineFilterValues } from './timeline-filters.js';

const { listFoundersMock, listMoneyAccountsMock } = vi.hoisted(() => ({
  listFoundersMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    foundersApi: { listFounders: listFoundersMock },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
  };
});

const FOUNDERS: FounderSummaryDto[] = [{ id: 'f1', name: 'Rafiq', mfaEnabled: false }];
const MONEY_ACCOUNTS: MoneyAccountDto[] = [
  { id: 'ma1', type: 'BANK', name: 'Main Bank', balance: '0.00', archivedAt: null },
];

describe('TimelineFilters', () => {
  beforeEach(() => {
    listFoundersMock.mockResolvedValue(FOUNDERS);
    listMoneyAccountsMock.mockResolvedValue(MONEY_ACCOUNTS);
  });

  it('reports an event-type change to the caller', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithProviders(<TimelineFilters value={{}} onChange={onChange} />);

    await user.selectOptions(screen.getByLabelText('Event type'), 'Expense');

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ entryType: 'EXPENSE' }));
  });

  it('does not offer Profit Allocation / Loss Allocation as event-type options (TL-08)', () => {
    renderWithProviders(<TimelineFilters value={{}} onChange={vi.fn()} />);
    const select = screen.getByLabelText('Event type');
    expect(screen.queryByText('Profit Allocation', { selector: 'option' })).not.toBeInTheDocument();
    expect(screen.queryByText('Loss Allocation', { selector: 'option' })).not.toBeInTheDocument();
    expect(select).toBeInTheDocument();
  });

  it('reports a founder change to the caller', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithProviders(<TimelineFilters value={{}} onChange={onChange} />);

    await waitFor(() => expect(screen.getByText('Rafiq')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Founder'), 'Rafiq');

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ founderId: 'f1' }));
  });

  it('reports a Money Location change to the caller', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithProviders(<TimelineFilters value={{}} onChange={onChange} />);

    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Money Location'), 'Main Bank');

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ moneyAccountId: 'ma1' }));
  });

  it('reports a date-from change to the caller', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithProviders(<TimelineFilters value={{}} onChange={onChange} />);

    await user.type(screen.getByLabelText('From'), '2026-01-01');

    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ dateFrom: '2026-01-01' }));
  });

  it('Clear filters is disabled with no active filters', () => {
    renderWithProviders(<TimelineFilters value={{}} onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeDisabled();
  });

  it('Clear filters is enabled and calls onChange({}) when a filter is active', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const active: TimelineFilterValues = { entryType: 'EXPENSE' };
    renderWithProviders(<TimelineFilters value={active} onChange={onChange} />);

    const clearButton = screen.getByRole('button', { name: 'Clear filters' });
    expect(clearButton).not.toBeDisabled();
    await user.click(clearButton);
    expect(onChange).toHaveBeenCalledWith({});
  });
});

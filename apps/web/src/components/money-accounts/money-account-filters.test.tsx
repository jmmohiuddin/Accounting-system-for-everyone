import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  MoneyAccountFilters,
  DEFAULT_MONEY_ACCOUNT_FILTERS,
  type MoneyAccountFilterValues,
} from './money-account-filters.js';

describe('MoneyAccountFilters', () => {
  it('reports a search change to the caller', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MoneyAccountFilters value={DEFAULT_MONEY_ACCOUNT_FILTERS} onChange={onChange} />);

    await user.type(screen.getByLabelText('Search'), 'Bank');

    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: expect.stringContaining('k') as string }),
    );
  });

  it('reports a type change to the caller', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MoneyAccountFilters value={DEFAULT_MONEY_ACCOUNT_FILTERS} onChange={onChange} />);

    await user.selectOptions(screen.getByLabelText('Type'), 'Cash');

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ type: 'CASH' }));
  });

  it('defaults to the Active status filter and reports a status change', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MoneyAccountFilters value={DEFAULT_MONEY_ACCOUNT_FILTERS} onChange={onChange} />);

    expect(screen.getByLabelText('Status')).toHaveValue('active');
    await user.selectOptions(screen.getByLabelText('Status'), 'Archived');

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ status: 'archived' }));
  });

  it('Clear filters is disabled at the default and calls onChange with the default when active', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const active: MoneyAccountFilterValues = { search: 'x', type: 'BANK', status: 'all' };
    const { rerender } = render(
      <MoneyAccountFilters value={DEFAULT_MONEY_ACCOUNT_FILTERS} onChange={onChange} />,
    );
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeDisabled();

    rerender(<MoneyAccountFilters value={active} onChange={onChange} />);
    const clearButton = screen.getByRole('button', { name: 'Clear filters' });
    expect(clearButton).not.toBeDisabled();
    await user.click(clearButton);
    expect(onChange).toHaveBeenCalledWith(DEFAULT_MONEY_ACCOUNT_FILTERS);
  });
});

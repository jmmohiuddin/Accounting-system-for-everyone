import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  AccountFilters,
  DEFAULT_ACCOUNT_FILTERS,
  type AccountFilterValues,
} from './account-filters.js';

describe('AccountFilters', () => {
  it('reports a search change to the caller', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<AccountFilters value={DEFAULT_ACCOUNT_FILTERS} onChange={onChange} />);

    await user.type(screen.getByLabelText('Search'), 'Tooling');

    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: expect.stringContaining('g') as string }),
    );
  });

  it('reports a type change to the caller', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<AccountFilters value={DEFAULT_ACCOUNT_FILTERS} onChange={onChange} />);

    await user.selectOptions(screen.getByLabelText('Type'), 'Expense');

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ type: 'EXPENSE' }));
  });

  it('defaults to the Active status filter and reports a status change', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<AccountFilters value={DEFAULT_ACCOUNT_FILTERS} onChange={onChange} />);

    expect(screen.getByLabelText('Status')).toHaveValue('active');
    await user.selectOptions(screen.getByLabelText('Status'), 'Archived');

    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ status: 'archived' }));
  });

  it('Clear filters is disabled at the default and calls onChange with the default when active', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const active: AccountFilterValues = { search: 'x', type: 'EXPENSE', status: 'all' };
    const { rerender } = render(
      <AccountFilters value={DEFAULT_ACCOUNT_FILTERS} onChange={onChange} />,
    );
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeDisabled();

    rerender(<AccountFilters value={active} onChange={onChange} />);
    const clearButton = screen.getByRole('button', { name: 'Clear filters' });
    expect(clearButton).not.toBeDisabled();
    await user.click(clearButton);
    expect(onChange).toHaveBeenCalledWith(DEFAULT_ACCOUNT_FILTERS);
  });
});

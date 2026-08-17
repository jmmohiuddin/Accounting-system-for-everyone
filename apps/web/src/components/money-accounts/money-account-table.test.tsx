import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MoneyAccountDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { MoneyAccountTable } from './money-account-table.js';

function account(overrides: Partial<MoneyAccountDto> = {}): MoneyAccountDto {
  return {
    id: 'ma1',
    type: 'BANK',
    name: 'Main Bank',
    balance: '150000.00',
    archivedAt: null,
    ...overrides,
  };
}

describe('MoneyAccountTable', () => {
  it('renders one row per account with name, type, status, and formatted balance', () => {
    renderWithProviders(<MoneyAccountTable accounts={[account()]} />);
    expect(screen.getByText('Main Bank')).toBeInTheDocument();
    expect(screen.getByText('Bank')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('৳ 1,50,000.00')).toBeInTheDocument();
  });

  it('shows the Archived status badge for an archived account', () => {
    renderWithProviders(
      <MoneyAccountTable accounts={[account({ archivedAt: '2026-01-01T00:00:00.000Z' })]} />,
    );
    expect(screen.getByText('Archived')).toBeInTheDocument();
  });

  it('the account name is a real link to its detail page', () => {
    renderWithProviders(<MoneyAccountTable accounts={[account()]} />);
    expect(screen.getByRole('link', { name: /Main Bank/ })).toHaveAttribute(
      'href',
      '/money-accounts/ma1',
    );
  });
});

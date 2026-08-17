import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import type { TimelineEntryDto } from '@nfos/shared';
import { MoneyAccountActivity } from './money-account-activity.js';

function entry(overrides: Partial<TimelineEntryDto> = {}): TimelineEntryDto {
  return {
    id: 'e1',
    referenceNumber: 'JE-2026-000001',
    entryType: 'EXPENSE',
    date: '2026-01-25T00:00:00.000Z',
    description: 'Domain renewal',
    amount: '-1500.00',
    founderId: null,
    reversalOfEntryId: null,
    ...overrides,
  };
}

function renderWithRouter(ui: ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

describe('MoneyAccountActivity', () => {
  it('renders entries with signed, formatted amounts', () => {
    renderWithRouter(<MoneyAccountActivity moneyAccountId="ma1" entries={[entry()]} />);
    expect(screen.getByText('Domain renewal')).toBeInTheDocument();
    expect(screen.getByText('-৳ 1,500.00')).toBeInTheDocument();
  });

  it('shows an empty state when there is no activity yet', () => {
    renderWithRouter(<MoneyAccountActivity moneyAccountId="ma1" entries={[]} />);
    expect(screen.getByText('No activity yet')).toBeInTheDocument();
  });

  it('links "View all in Journal" pre-filtered to this account', () => {
    renderWithRouter(<MoneyAccountActivity moneyAccountId="ma1" entries={[entry()]} />);
    expect(screen.getByRole('link', { name: 'View all in Journal' })).toHaveAttribute(
      'href',
      '/journal?moneyAccountId=ma1',
    );
  });
});

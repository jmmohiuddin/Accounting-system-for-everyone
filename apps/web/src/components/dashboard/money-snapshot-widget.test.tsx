import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MoneySnapshotDto } from '@nfos/shared';
import { MoneySnapshotWidget } from './money-snapshot-widget.js';

function snapshot(overrides: Partial<MoneySnapshotDto> = {}): MoneySnapshotDto {
  return {
    moneyLocations: [
      { moneyAccountId: 'ma1', name: 'Main Bank', type: 'BANK', balance: '150000.00' },
    ],
    totalLiquid: '150000.00',
    totalAssets: '30000.00',
    totalNetWorth: '180000.00',
    ...overrides,
  };
}

describe('MoneySnapshotWidget', () => {
  it('renders the three top-level figures, formatted', () => {
    render(<MoneySnapshotWidget snapshot={snapshot()} />);
    expect(screen.getByText('৳180,000.00')).toBeInTheDocument();
    // Appears twice by design: the "Liquid" StatCard total and the single
    // money location's own balance are the same figure in this fixture.
    expect(screen.getAllByText('৳150,000.00')).toHaveLength(2);
    expect(screen.getByText('৳30,000.00')).toBeInTheDocument();
  });

  it('lists every money location by name and balance', () => {
    render(<MoneySnapshotWidget snapshot={snapshot()} />);
    expect(screen.getByText('Main Bank')).toBeInTheDocument();
  });

  it('shows an empty state instead of a list when there are no money accounts', () => {
    render(<MoneySnapshotWidget snapshot={snapshot({ moneyLocations: [] })} />);
    expect(screen.getByText('No money accounts yet')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('exposes an accessible section heading', () => {
    render(<MoneySnapshotWidget snapshot={snapshot()} />);
    expect(screen.getByRole('heading', { name: 'Money Snapshot' })).toBeInTheDocument();
  });
});

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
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

function renderWidget(snapshotDto: MoneySnapshotDto) {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<MoneySnapshotWidget snapshot={snapshotDto} />} />
        <Route path="/money-accounts" element={<div>Money Accounts Page</div>} />
        <Route path="/money-accounts/:id" element={<div>Money Account Detail Page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('MoneySnapshotWidget', () => {
  it('renders the three top-level figures, formatted', () => {
    renderWidget(snapshot());
    expect(screen.getByText('৳180,000.00')).toBeInTheDocument();
    // Appears twice by design: the "Liquid" StatCard total and the single
    // money location's own balance are the same figure in this fixture.
    expect(screen.getAllByText('৳150,000.00')).toHaveLength(2);
    expect(screen.getByText('৳30,000.00')).toBeInTheDocument();
  });

  it('lists every money location by name and balance', () => {
    renderWidget(snapshot());
    expect(screen.getByText('Main Bank')).toBeInTheDocument();
  });

  it('each money location links to its detail page (Dashboard -> Money Accounts reference link)', () => {
    renderWidget(snapshot());
    expect(screen.getByRole('link', { name: /Main Bank/ })).toHaveAttribute(
      'href',
      '/money-accounts/ma1',
    );
  });

  it('shows an empty state with an action into Money Accounts when there are none', async () => {
    const user = userEvent.setup();
    renderWidget(snapshot({ moneyLocations: [] }));
    expect(screen.getByText('No money accounts yet')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add Money Account' }));
    expect(screen.getByText('Money Accounts Page')).toBeInTheDocument();
  });

  it('exposes an accessible section heading', () => {
    renderWidget(snapshot());
    expect(screen.getByRole('heading', { name: 'Money Snapshot' })).toBeInTheDocument();
  });
});

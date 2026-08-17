import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { FounderProfileDto } from '@nfos/shared';
import { makeFounderProfile } from '@/test/dashboard-fixture.js';
import { FounderEquityWidget } from './founder-equity-widget.js';

function renderWidget(founders: FounderProfileDto[]) {
  return render(
    <MemoryRouter>
      <FounderEquityWidget founders={founders} />
    </MemoryRouter>,
  );
}

describe('FounderEquityWidget', () => {
  it('renders a card per founder with Capital/Profit/Total Equity', () => {
    renderWidget([
      makeFounderProfile(),
      makeFounderProfile({
        founderId: 'f2',
        founderName: 'Mohiuddin R',
        capitalBalance: '80000.00',
        profitShareBalance: '10000.00',
        totalEquity: '90000.00',
      }),
    ]);
    expect(screen.getByText('Abul Bashar Maruf')).toBeInTheDocument();
    expect(screen.getByText('Mohiuddin R')).toBeInTheDocument();
    expect(screen.getByText('৳ 1,40,000.00')).toBeInTheDocument();
    expect(screen.getByText('৳ 90,000.00')).toBeInTheDocument();
  });

  it('gives every founder their own drill target, and never one shared link (FR-178, SEC-01)', () => {
    renderWidget([
      makeFounderProfile(),
      makeFounderProfile({ founderId: 'f2', founderName: 'Mohiuddin R' }),
    ]);
    // Per card, not per section. A single section-level link would have to
    // pick a founder to open, and picking one is exactly the ranking SEC-01
    // exists to prevent — the two are shown side by side, never compared.
    expect(
      screen.getByRole('link', { name: "See where Abul Bashar Maruf's share came from" }),
    ).toHaveAttribute('href', '/reports/founder-equity/f1');
    expect(
      screen.getByRole('link', { name: "See where Mohiuddin R's share came from" }),
    ).toHaveAttribute('href', '/reports/founder-equity/f2');
  });

  it('shows an empty state when there are no founders with equity yet', () => {
    renderWidget([]);
    expect(screen.getByText('No founder equity yet')).toBeInTheDocument();
    // Nothing to drill into, so nothing pretends there is.
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

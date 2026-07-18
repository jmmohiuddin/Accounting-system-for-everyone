import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { FounderProfileDto } from '@nfos/shared';
import { FounderEquityWidget } from './founder-equity-widget.js';

function founder(overrides: Partial<FounderProfileDto> = {}): FounderProfileDto {
  return {
    founderId: 'f1',
    founderName: 'Abul Bashar Maruf',
    capitalBalance: '100000.00',
    profitShareBalance: '40000.00',
    totalEquity: '140000.00',
    ...overrides,
  };
}

describe('FounderEquityWidget', () => {
  it('renders a card per founder with Capital/Profit/Total Equity', () => {
    render(
      <FounderEquityWidget
        founders={[
          founder(),
          founder({ founderId: 'f2', founderName: 'Mohiuddin R', totalEquity: '90000.00' }),
        ]}
      />,
    );
    expect(screen.getByText('Abul Bashar Maruf')).toBeInTheDocument();
    expect(screen.getByText('Mohiuddin R')).toBeInTheDocument();
    expect(screen.getByText('৳140,000.00')).toBeInTheDocument();
    expect(screen.getByText('৳90,000.00')).toBeInTheDocument();
  });

  it('shows an empty state when there are no founders with equity yet', () => {
    render(<FounderEquityWidget founders={[]} />);
    expect(screen.getByText('No founder equity yet')).toBeInTheDocument();
  });
});

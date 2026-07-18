import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { RunwayDto } from '@nfos/shared';
import { RunwayWidget } from './runway-widget.js';

describe('RunwayWidget', () => {
  it('renders the runway in months plus average spend', () => {
    const runway: RunwayDto = {
      liquidBalance: '100000.00',
      avgMonthlyExpense: '5000.00',
      runwayMonths: '20.0',
    };
    render(<RunwayWidget runway={runway} />);
    expect(screen.getByText('20.0 months')).toBeInTheDocument();
    expect(screen.getByText(/৳5,000\.00 avg\. monthly spend/)).toBeInTheDocument();
  });

  it('shows an honest message instead of a fabricated number when there is no expense history', () => {
    const runway: RunwayDto = {
      liquidBalance: '100000.00',
      avgMonthlyExpense: '0.00',
      runwayMonths: null,
    };
    render(<RunwayWidget runway={runway} />);
    expect(screen.getByText('Not enough history yet')).toBeInTheDocument();
    expect(screen.queryByText(/months/)).not.toBeInTheDocument();
  });
});

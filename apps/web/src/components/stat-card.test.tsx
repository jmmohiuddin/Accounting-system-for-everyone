import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatCard } from './stat-card';

describe('StatCard', () => {
  it('renders label, value, and a trend that respects isPositive semantics', () => {
    const { rerender } = render(
      <StatCard
        label="Financial Health"
        value="92%"
        trend={{ direction: 'up', label: 'Improving', isPositive: true }}
      />,
    );
    expect(screen.getByText('Financial Health')).toBeInTheDocument();
    expect(screen.getByText('92%')).toBeInTheDocument();
    expect(screen.getByText('Improving').className).toContain('emerald');

    // Same "up" direction, but bad news (e.g. expenses rising) — must not be green.
    rerender(
      <StatCard
        label="Marketing Expense"
        value="৳ 65,000.00"
        trend={{ direction: 'up', label: 'Up 18% this month', isPositive: false }}
      />,
    );
    expect(screen.getByText('Up 18% this month').className).toContain('destructive');
  });
});

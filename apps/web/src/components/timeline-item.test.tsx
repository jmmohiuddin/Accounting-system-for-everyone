import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TimelineItem } from './timeline-item';

describe('TimelineItem', () => {
  it('renders a plain-language description, date, location, and signed amount', () => {
    render(
      <TimelineItem
        date="25 Jan"
        description="Client Payment received"
        amount="৳ 80,000.00"
        direction="in"
        moneyLocation="Primary Bank"
      />,
    );
    expect(screen.getByText('Client Payment received')).toBeInTheDocument();
    expect(screen.getByText('25 Jan · Primary Bank')).toBeInTheDocument();
    expect(screen.getByText('৳ 80,000.00')).toBeInTheDocument();
  });
});

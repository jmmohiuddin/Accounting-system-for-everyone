import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DueStatusBadge } from './due-status-badge.js';

describe('DueStatusBadge', () => {
  it('shows Overdue regardless of status when overdue is true', () => {
    render(<DueStatusBadge status="PARTIALLY_PAID" overdue />);
    expect(screen.getByText('Overdue')).toBeInTheDocument();
  });

  it('shows Paid for PAID, not overdue', () => {
    render(<DueStatusBadge status="PAID" overdue={false} />);
    expect(screen.getByText('Paid')).toBeInTheDocument();
  });

  it('shows Partially Paid for PARTIALLY_PAID, not overdue', () => {
    render(<DueStatusBadge status="PARTIALLY_PAID" overdue={false} />);
    expect(screen.getByText('Partially Paid')).toBeInTheDocument();
  });

  it('shows Unpaid for UNPAID, not overdue', () => {
    render(<DueStatusBadge status="UNPAID" overdue={false} />);
    expect(screen.getByText('Unpaid')).toBeInTheDocument();
  });
});

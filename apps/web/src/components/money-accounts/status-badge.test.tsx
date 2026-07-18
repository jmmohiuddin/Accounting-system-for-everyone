import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MoneyAccountStatusBadge } from './status-badge.js';

describe('MoneyAccountStatusBadge', () => {
  it('shows "Active" when archivedAt is null', () => {
    render(<MoneyAccountStatusBadge archivedAt={null} />);
    expect(screen.getByText('Active')).toBeInTheDocument();
  });

  it('shows "Archived" when archivedAt is set', () => {
    render(<MoneyAccountStatusBadge archivedAt="2026-01-01T00:00:00.000Z" />);
    expect(screen.getByText('Archived')).toBeInTheDocument();
  });
});

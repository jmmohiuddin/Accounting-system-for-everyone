import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Badge } from './badge';

describe('Badge', () => {
  it('renders its label and applies the requested semantic variant', () => {
    render(<Badge variant="success">Reconciled</Badge>);
    const badge = screen.getByText('Reconciled');
    expect(badge).toBeInTheDocument();
    expect(badge.className).toContain('emerald');
  });
});

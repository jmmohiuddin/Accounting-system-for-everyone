import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Badge } from './badge';

describe('Badge', () => {
  it('renders its label and applies the requested semantic variant', () => {
    render(<Badge variant="success">Reconciled</Badge>);
    const badge = screen.getByText('Reconciled');
    expect(badge).toBeInTheDocument();
    expect(badge.className).toContain('text-success');
  });

  it('takes its semantic colours from tokens, never from the raw palette (G-01)', () => {
    // These variants were `bg-emerald-600` and `bg-amber-500` for as long as
    // `--success` and `--warning` did not exist. The assertion is on the
    // absence, not on the replacement: a design system whose first rule is
    // "no screen introduces a colour on its own" needs the rule checkable
    // somewhere, and the primitives are where a raw palette value would land
    // first.
    const { container } = render(
      <>
        <Badge variant="success">Reconciled</Badge>
        <Badge variant="warning">Overdue</Badge>
        <Badge variant="destructive">Failed</Badge>
      </>,
    );
    expect(container.innerHTML).not.toMatch(/emerald|amber|-(red|green|yellow|orange)-\d/);
  });

  it('keeps destructive filled and the quieter states tinted (D2/C-03)', () => {
    const { rerender } = render(<Badge variant="destructive">Failed</Badge>);
    // Alarm is proportionate exactly once, and this is it.
    expect(screen.getByText('Failed').className).toContain('bg-destructive-surface');

    rerender(<Badge variant="warning">Overdue</Badge>);
    // A status the record carries, not a claim the interface is making.
    expect(screen.getByText('Overdue').className).toContain('bg-warning/10');
  });
});

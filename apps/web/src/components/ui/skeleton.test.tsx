import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Skeleton } from './skeleton';

describe('Skeleton', () => {
  it('renders a pulsing placeholder block', () => {
    const { container } = render(<Skeleton className="h-4 w-32" data-testid="sk" />);
    const el = container.querySelector('[data-testid="sk"]');
    expect(el).toBeInTheDocument();
    expect(el?.className).toContain('animate-pulse');
  });

  it('stops pulsing under prefers-reduced-motion (A-08)', () => {
    const { container } = render(<Skeleton className="h-4 w-32" data-testid="sk" />);
    // This is the most-rendered animation in the product: every table, card
    // and report section puts several on screen at once while it loads, so
    // a page mid-load was the single largest source of motion for a reader
    // who asked for less of it. The block still renders and still holds the
    // layout — it simply stops breathing.
    expect(container.querySelector('[data-testid="sk"]')?.className).toContain(
      'motion-reduce:animate-none',
    );
  });
});

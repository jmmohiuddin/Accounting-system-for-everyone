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
});

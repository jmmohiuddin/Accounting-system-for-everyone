import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from './button';

describe('infrastructure smoke test: Button (shadcn/ui + Tailwind pipeline)', () => {
  it('renders with its label and default variant classes', () => {
    render(<Button>Click me</Button>);
    const button = screen.getByRole('button', { name: 'Click me' });
    expect(button).toBeInTheDocument();
    expect(button.className).toContain('bg-brand-accent');
  });
});

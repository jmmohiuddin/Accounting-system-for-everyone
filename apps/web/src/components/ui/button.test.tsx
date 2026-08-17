import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './button';

describe('infrastructure smoke test: Button (shadcn/ui + Tailwind pipeline)', () => {
  it('renders with its label and default variant classes', () => {
    render(<Button>Click me</Button>);
    const button = screen.getByRole('button', { name: 'Click me' });
    expect(button).toBeInTheDocument();
    expect(button.className).toContain('bg-brand-accent');
  });
});

describe('Button — the §6.4 loading state', () => {
  it('keeps the label while busy, and says it is busy in words (§10, A-03)', () => {
    render(<Button loading>Record payment</Button>);

    // Eighty-one callers were hand-rolling `disabled={isSubmitting}` plus a
    // label swap, which produced eighty-one slightly different busy states
    // — and the swap threw away the one piece of information that matters
    // at that moment: WHICH action is in flight. The label survives, and
    // the busy state is added to it.
    const button = screen.getByRole('button', { name: 'Working… Record payment' });
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toBeDisabled();
    // A-03/§17: the spinner is decoration, the word is the meaning. A
    // rotating icon alone means nothing to a reader who cannot see it.
    expect(screen.getByText('Working…', { exact: false })).toHaveClass('sr-only');
  });

  it('does not animate the spinner under prefers-reduced-motion (A-08/§10)', () => {
    const { container } = render(<Button loading>Save</Button>);
    const spinner = container.querySelector('.animate-spin');
    expect(spinner?.getAttribute('class')).toContain('motion-reduce:animate-none');
  });

  it('never reports progress as a counting percentage (§10)', () => {
    render(
      <Button loading loadingLabel="Uploading…">
        Attach receipt
      </Button>,
    );
    // §10 is explicit: progress is a WORD. A number climbing toward its
    // real value is untrustworthy, and worse when the thing being counted
    // is the user's own document.
    expect(screen.getByRole('button', { name: 'Uploading… Attach receipt' })).toBeInTheDocument();
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  });

  it('refuses clicks while loading', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Post
      </Button>,
    );
    await user.click(screen.getByRole('button'));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('is backwards-compatible: a caller that never passes `loading` is untouched', () => {
    render(<Button>Post</Button>);
    const button = screen.getByRole('button', { name: 'Post' });
    expect(button).not.toHaveAttribute('aria-busy');
    expect(button).not.toBeDisabled();
  });

  it('keeps `asChild` to a single child, spinner or not', () => {
    // A Radix Slot has exactly one child by contract; injecting a spinner
    // would break it. Callers using `asChild` are navigating, not
    // submitting, so there is nothing to be busy about.
    render(
      <Button asChild loading>
        <a href="/reports">Reports</a>
      </Button>,
    );
    expect(screen.getByRole('link', { name: 'Reports' })).toBeInTheDocument();
  });
});

describe('Button — A-04 touch targets', () => {
  it('gives the dense `sm` size a 44px target without 44px of paint', () => {
    render(<Button size="sm">Edit</Button>);
    const button = screen.getByRole('button', { name: 'Edit' });

    // `sm` exists for dense in-row table actions, where 44px of button
    // would set the row height for the whole table. A-04 has no exception
    // for density — but it is a rule about the TARGET, not about the ink,
    // so the paint stays 36px and a transparent overlay carries the target.
    expect(button.className).toContain('h-9');
    expect(button.className).toContain('after:h-11');
    expect(button.className).toContain('relative');
  });

  it('paints every other size at 44px outright', () => {
    const { rerender } = render(<Button>Post</Button>);
    expect(screen.getByRole('button').className).toContain('h-11');
    rerender(<Button size="lg">Post</Button>);
    expect(screen.getByRole('button').className).toContain('h-11');
    rerender(
      <Button size="icon" aria-label="Close">
        ×
      </Button>,
    );
    expect(screen.getByRole('button').className).toContain('h-11');
  });
});

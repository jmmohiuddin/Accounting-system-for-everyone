import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CursorPagination } from './cursor-pagination.js';

describe('CursorPagination', () => {
  it('disables Previous when there is no previous page, and Next when there is no next page', () => {
    render(
      <CursorPagination
        hasPrevious={false}
        hasNext={false}
        onPrevious={vi.fn()}
        onNext={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('calls onNext/onPrevious when their buttons are enabled and clicked', async () => {
    const user = userEvent.setup();
    const onPrevious = vi.fn();
    const onNext = vi.fn();
    render(<CursorPagination hasPrevious hasNext onPrevious={onPrevious} onNext={onNext} />);

    await user.click(screen.getByRole('button', { name: 'Previous' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));

    expect(onPrevious).toHaveBeenCalledOnce();
    expect(onNext).toHaveBeenCalledOnce();
  });

  it('disables both buttons while a page fetch is in flight', () => {
    render(<CursorPagination hasPrevious hasNext onPrevious={vi.fn()} onNext={vi.fn()} disabled />);
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });
});

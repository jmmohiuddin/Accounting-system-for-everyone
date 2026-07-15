import { Inbox } from 'lucide-react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EmptyState } from './empty-state';

describe('EmptyState', () => {
  it('renders title/description and an optional action', async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    render(
      <EmptyState
        icon={Inbox}
        title="No transactions yet"
        description="Record your first income or expense to see it here."
        actionLabel="Record Income"
        onAction={onAction}
      />,
    );
    expect(screen.getByText('No transactions yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Record Income' }));
    expect(onAction).toHaveBeenCalledOnce();
  });
});

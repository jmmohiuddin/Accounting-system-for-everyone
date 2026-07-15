import { FileText } from 'lucide-react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ReportCard } from './report-card';

describe('ReportCard', () => {
  it('renders title/description and fires its action', async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    render(
      <ReportCard
        icon={FileText}
        title="Founder Equity Statement"
        description="Capital, profit share, and loan activity for any date range."
        actionLabel="Open"
        onAction={onAction}
      />,
    );
    expect(screen.getByText('Founder Equity Statement')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(onAction).toHaveBeenCalledOnce();
  });
});

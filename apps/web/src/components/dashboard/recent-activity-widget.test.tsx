import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import type { TimelineEntryDto } from '@nfos/shared';
import { RecentActivityWidget } from './recent-activity-widget.js';

function entry(overrides: Partial<TimelineEntryDto> = {}): TimelineEntryDto {
  return {
    id: 'e1',
    referenceNumber: 'JE-2026-000001',
    entryType: 'REVENUE',
    date: '2026-01-25T00:00:00.000Z',
    description: 'Client payment received',
    amount: '80000.00',
    founderId: null,
    reversalOfEntryId: null,
    ...overrides,
  };
}

function renderWithRouter(ui: ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

describe('RecentActivityWidget', () => {
  it('renders each entry with a signed, formatted amount', () => {
    renderWithRouter(<RecentActivityWidget entries={[entry()]} />);
    expect(screen.getByText('Client payment received')).toBeInTheDocument();
    expect(screen.getByText('+৳ 80,000.00')).toBeInTheDocument();
  });

  it('renders a negative entry with a minus sign, not a double sign', () => {
    renderWithRouter(
      <RecentActivityWidget
        entries={[entry({ description: 'Domain registration', amount: '-1500.00' })]}
      />,
    );
    expect(screen.getByText('-৳ 1,500.00')).toBeInTheDocument();
  });

  it('renders an em dash for entries with no headline amount', () => {
    renderWithRouter(<RecentActivityWidget entries={[entry({ amount: null })]} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('shows an empty state when there is no activity yet', () => {
    renderWithRouter(<RecentActivityWidget entries={[]} />);
    expect(screen.getByText('No activity yet')).toBeInTheDocument();
  });

  it('links to the full Timeline page', () => {
    renderWithRouter(<RecentActivityWidget entries={[entry()]} />);
    expect(screen.getByRole('link', { name: 'View all' })).toHaveAttribute('href', '/timeline');
  });
});

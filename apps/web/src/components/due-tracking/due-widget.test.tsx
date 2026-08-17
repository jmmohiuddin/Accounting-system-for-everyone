import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { AgingBucketDto } from '@nfos/shared';
import { DueWidget, type DueWidgetReport } from './due-widget.js';

function report(overrides: Partial<DueWidgetReport> = {}): DueWidgetReport {
  const aging: AgingBucketDto[] = [
    { label: 'CURRENT', amount: '450.00' },
    { label: '1-30', amount: '0.00' },
    { label: '31-60', amount: '0.00' },
    { label: '61-90', amount: '0.00' },
    { label: '90+', amount: '0.00' },
  ];
  return { companyTotalDue: '450.00', overdueTotal: '0.00', aging, ...overrides };
}

function renderWidget(data: DueWidgetReport) {
  return render(
    <MemoryRouter>
      <DueWidget
        headingId="test-due-heading"
        title="Client Due"
        viewAllHref="/clients"
        viewAllLabel="View all clients"
        totalLabel="Total Client Due"
        overdueTrendLabel="Past 15-day terms (BR-10)"
        report={data}
      />
    </MemoryRouter>,
  );
}

describe('DueWidget', () => {
  it('renders the title, total, and overdue figures', () => {
    renderWidget(report());
    expect(screen.getByText('Client Due')).toBeInTheDocument();
    expect(screen.getByText('Total Client Due')).toBeInTheDocument();
    expect(screen.getAllByText('৳ 450.00').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Overdue')).toBeInTheDocument();
  });

  it('shows the overdue trend label only when something is actually overdue', () => {
    renderWidget(report({ overdueTotal: '100.00' }));
    expect(screen.getByText('Past 15-day terms (BR-10)')).toBeInTheDocument();
  });

  it('omits the overdue trend label when nothing is overdue', () => {
    renderWidget(report({ overdueTotal: '0.00' }));
    expect(screen.queryByText('Past 15-day terms (BR-10)')).not.toBeInTheDocument();
  });

  it('only shows non-zero aging buckets', () => {
    renderWidget(
      report({
        aging: [
          { label: 'CURRENT', amount: '0.00' },
          { label: '1-30', amount: '200.00' },
          { label: '31-60', amount: '0.00' },
          { label: '61-90', amount: '0.00' },
          { label: '90+', amount: '0.00' },
        ],
      }),
    );
    expect(screen.getByText('1-30:')).toBeInTheDocument();
    expect(screen.queryByText('CURRENT:')).not.toBeInTheDocument();
  });

  it('links "view all" to the caller-supplied href', () => {
    renderWidget(report());
    expect(screen.getByRole('link', { name: 'View all clients' })).toHaveAttribute(
      'href',
      '/clients',
    );
  });
});

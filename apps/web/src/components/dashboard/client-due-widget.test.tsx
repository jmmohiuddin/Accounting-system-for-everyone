import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { ClientDueReportDto } from '@nfos/shared';
import { ClientDueWidget } from './client-due-widget.js';

function report(overrides: Partial<ClientDueReportDto> = {}): ClientDueReportDto {
  return {
    companyTotalDue: '450.00',
    overdueTotal: '0.00',
    aging: [
      { label: 'CURRENT', amount: '450.00' },
      { label: '1-30', amount: '0.00' },
      { label: '31-60', amount: '0.00' },
      { label: '61-90', amount: '0.00' },
      { label: '90+', amount: '0.00' },
    ],
    clients: [],
    ...overrides,
  };
}

function renderWidget(data: ClientDueReportDto) {
  return render(
    <MemoryRouter>
      <ClientDueWidget report={data} />
    </MemoryRouter>,
  );
}

describe('ClientDueWidget', () => {
  it('renders the company total and overdue figures', () => {
    renderWidget(report());
    expect(screen.getByText('Total Client Due')).toBeInTheDocument();
    // "৳450.00" appears twice: the Total Client Due stat and the CURRENT
    // aging bucket, which happen to be the same figure in this fixture.
    expect(screen.getAllByText('৳450.00').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Overdue')).toBeInTheDocument();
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
});

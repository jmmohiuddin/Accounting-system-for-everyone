import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { ProfitAndLossDto } from '@nfos/shared';
import { ThisMonthPnlWidget } from './this-month-pnl-widget.js';

function pnl(overrides: Partial<ProfitAndLossDto> = {}): ProfitAndLossDto {
  return {
    startDate: '2026-07-01T00:00:00.000Z',
    endDate: '2026-07-28T23:59:59.999Z',
    revenueLines: [],
    totalRevenue: '10000.00',
    expenseLines: [],
    totalExpense: '4000.00',
    operatingProfit: '6000.00',
    otherIncomeLines: [],
    totalOtherIncome: '0.00',
    otherExpenseLines: [],
    totalOtherExpense: '0.00',
    netProfit: '6000.00',
    ...overrides,
  };
}

function renderWidget(data: ProfitAndLossDto) {
  return render(
    <MemoryRouter>
      <ThisMonthPnlWidget pnl={data} />
    </MemoryRouter>,
  );
}

describe('ThisMonthPnlWidget', () => {
  it('renders Revenue, Expenses, and Net Profit from the exact same P&L totals the report uses', () => {
    renderWidget(pnl());
    expect(screen.getByText('৳10,000.00')).toBeInTheDocument();
    expect(screen.getByText('৳4,000.00')).toBeInTheDocument();
    expect(screen.getByText('৳6,000.00')).toBeInTheDocument();
    expect(screen.getByText('Profit this month')).toBeInTheDocument();
  });

  it('shows a Loss label when net profit is negative', () => {
    renderWidget(pnl({ netProfit: '-1500.00' }));
    expect(screen.getByText('-৳1,500.00')).toBeInTheDocument();
    expect(screen.getByText('Loss this month')).toBeInTheDocument();
  });

  it('links to the full Profit & Loss report', () => {
    renderWidget(pnl());
    expect(screen.getByRole('link', { name: 'View Profit & Loss' })).toHaveAttribute(
      'href',
      '/reports/profit-and-loss',
    );
  });
});

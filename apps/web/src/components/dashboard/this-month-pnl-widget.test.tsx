import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { ProfitAndLossDto } from '@nfos/shared';
import { ThisMonthPnlWidget, type ThisMonthPnlWidgetProps } from './this-month-pnl-widget.js';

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

function renderWidget(props: ThisMonthPnlWidgetProps) {
  return render(
    <MemoryRouter>
      <ThisMonthPnlWidget {...props} />
    </MemoryRouter>,
  );
}

describe('ThisMonthPnlWidget', () => {
  it('renders Revenue, Expenses, and Net Profit from the exact same P&L totals the report uses', () => {
    renderWidget({ pnl: pnl() });
    expect(screen.getByText('৳ 10,000.00')).toBeInTheDocument();
    expect(screen.getByText('৳ 4,000.00')).toBeInTheDocument();
    expect(screen.getByText('৳ 6,000.00')).toBeInTheDocument();
    expect(screen.getByText('Profit this month')).toBeInTheDocument();
  });

  it('shows a Loss label when net profit is negative', () => {
    renderWidget({ pnl: pnl({ netProfit: '-1500.00' }) });
    expect(screen.getByText('(৳ 1,500.00)')).toBeInTheDocument();
    expect(screen.getByText('Loss this month')).toBeInTheDocument();
  });

  it('links straight to the Income Statement, not through the retired report', () => {
    // `/reports/profit-and-loss` still resolves — it is a redirect kept for
    // old bookmarks — so a test asserting the old href would keep passing
    // while every reader took a pointless hop. The assertion is on the
    // destination the product actually means.
    renderWidget({ pnl: pnl() });
    expect(screen.getByRole('link', { name: 'See what you made' })).toHaveAttribute(
      'href',
      '/reports/income-statement',
    );
  });

  it('does not caption the sales figure "Revenue", because it is net of deductions', () => {
    // `totalRevenue` already has sales returns and discounts inside it: both
    // are REVENUE-typed accounts carrying negative movements, so they sit
    // within this figure rather than beside it. Captioning it "Revenue"
    // invites the reader to treat it as gross sales — the exact
    // gross-versus-net ambiguity that retired the standalone P&L report.
    renderWidget({ pnl: pnl() });
    expect(screen.queryByText('Revenue')).not.toBeInTheDocument();
    expect(screen.getByText(/after returns and discounts/i)).toBeInTheDocument();
  });

  it("states last month's own figures beside this month's (FR-171)", () => {
    // A month's profit means almost nothing on its own. Ten thousand taka of
    // revenue is a good month or a collapse depending entirely on what the
    // month before it did.
    renderWidget({
      pnl: pnl(),
      previousPnl: pnl({
        totalRevenue: '7500.00',
        totalExpense: '5000.00',
        netProfit: '2500.00',
      }),
      previousLabel: 'June',
    });
    expect(screen.getByText('June: ৳ 7,500.00')).toBeInTheDocument();
    expect(screen.getByText('June: ৳ 5,000.00')).toBeInTheDocument();
    expect(screen.getByText('June: ৳ 2,500.00')).toBeInTheDocument();
  });

  it('states the prior figure rather than subtracting it (A6)', () => {
    renderWidget({
      pnl: pnl(),
      previousPnl: pnl({ netProfit: '2500.00' }),
      previousLabel: 'June',
    });
    // `6,000 − 2,500` is a financial figure, and the client may not derive
    // one. These values are exact decimal strings precisely so no screen can
    // quietly parse them to floats and do arithmetic on them; a change
    // column needs the P&L endpoint to carry the delta itself, the way
    // `StatementFigureDto` carries `variance`. When it does, the formatter
    // is `formatSignedMoney` — explicit +/- on both directions, never
    // parentheses, because a parenthesised figure in a change column reads
    // as a negative BALANCE rather than a decrease (N-03a).
    expect(screen.queryByText(/[+−-]৳/)).not.toBeInTheDocument();
    expect(screen.queryByText('৳ 3,500.00')).not.toBeInTheDocument();
  });

  it('falls back to the plain profit/loss statement when there is nothing to compare against', () => {
    // The first month a business exists has no prior month, and inventing a
    // zero to compare against would report a fictional doubling.
    renderWidget({ pnl: pnl(), previousPnl: undefined });
    expect(screen.getByText('Profit this month')).toBeInTheDocument();
    expect(screen.queryByText(/Last month/)).not.toBeInTheDocument();
  });
});

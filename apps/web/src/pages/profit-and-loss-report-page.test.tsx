import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ProfitAndLossReportPage } from './profit-and-loss-report-page.js';

/**
 * W-5 — the Phase 1A Profit & Loss is retired to a redirect.
 *
 * This suite used to assert that the page rendered a statement. Those
 * expectations are superseded rather than broken: two reports answered "what
 * did we earn?", and while they agree on every headline figure, the legacy
 * one captions net sales as "Total Revenue", lists Sales Returns and
 * Discounts as though they were sales, and has no gross profit line. The
 * reasoning is written out on the page itself.
 *
 * What has to be pinned now is the redirect, because the alternative to a
 * redirect was deletion — and deletion is what would quietly break the
 * Dashboard's "this month" widget, which still links here.
 */
function renderAt(route: string) {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <Routes>
        <Route path="/reports/profit-and-loss" element={<ProfitAndLossReportPage />} />
        <Route path="/reports/income-statement" element={<h1>Income Statement</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ProfitAndLossReportPage', () => {
  it('sends the reader to the Income Statement, the statement of record for this question', () => {
    renderAt('/reports/profit-and-loss');

    expect(screen.getByRole('heading', { name: 'Income Statement' })).toBeInTheDocument();
  });

  it('renders no report of its own — no second answer to the same question', () => {
    const { container } = renderAt('/reports/profit-and-loss');

    expect(container.querySelector('table')).toBeNull();
    // The caption that made the legacy report a misstatement rather than
    // merely a duplicate: its "Total Revenue" was already net of returns
    // and discounts.
    expect(container.textContent).not.toContain('Total Revenue');
  });
});

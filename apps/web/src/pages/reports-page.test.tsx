import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { FounderSummaryDto } from '@nfos/shared';
import { ReportsPage } from './reports-page.js';
import { ACCOUNTING_ONLY_STATEMENT_ROUTES } from '@/components/statements';
import { ModeProvider, isAccountingOnlyRoute, term, type Mode } from '@/mode';

const { listFoundersMock } = vi.hoisted(() => ({ listFoundersMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, foundersApi: { listFounders: listFoundersMock } };
});

const FOUNDERS: FounderSummaryDto[] = [
  { id: 'f1', name: 'Abul Bashar Maruf', mfaEnabled: false },
  { id: 'f2', name: 'Mohiuddin R', mfaEnabled: false },
];

/** Defaults to Accounting mode: this suite was written against the
 * Accounting-mode wording, and Document 8 M-05 keeps both modes on the same
 * route, so the mode is the only thing that has to be stated. Simple-mode
 * vocabulary for this screen is covered by
 * `src/mode/simple-mode-vocabulary.test.tsx`. */
function renderPage(mode: Mode = 'ACCOUNTING') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ModeProvider initialMode={mode}>
        <MemoryRouter initialEntries={['/reports']}>
          <Routes>
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/reports/trial-balance" element={<div>Trial Balance Page</div>} />
            <Route path="/reports/income-statement" element={<div>Income Statement Page</div>} />
            {/* Stood up so the W-5 test below can tell the two destinations
                apart: a card that still pointed at the retired report would
                land here instead, and the assertion would fail loudly rather
                than 404 silently. */}
            <Route
              path="/reports/profit-and-loss"
              element={<div>Retired Profit and Loss Page</div>}
            />
            <Route
              path="/reports/founder-equity/:founderId"
              element={<div>Founder Equity Page</div>}
            />
          </Routes>
        </MemoryRouter>
      </ModeProvider>
    </QueryClientProvider>,
  );
}

describe('ReportsPage', () => {
  it('shows a Trial Balance card in Accounting mode', async () => {
    listFoundersMock.mockResolvedValue(FOUNDERS);
    renderPage();

    await waitFor(() => expect(screen.getByText('Trial Balance')).toBeInTheDocument());
  });

  /**
   * This test replaces one called "always shows a Trial Balance card", and
   * the word "always" was the bug.
   *
   * §2.1 resolves the Trial Balance by HIDING the surface in Simple mode
   * rather than paraphrasing it — its name and both its columns are Tier 1
   * terms, and a trial balance without debit and credit columns is not a
   * trial balance. A card reading "Check everything adds up" that lands the
   * reader on Trial Balance / Debit / Credit is the V-01a failure the rule
   * exists to prevent, and the Tier 1 DOM guard cannot catch it: the card's
   * own wording is clean, and the violation is one navigation away.
   *
   * V-01b: absent, not dimmed and not `sr-only`.
   */
  it('V-01a: the Trial Balance card is ABSENT in Simple mode, not renamed', async () => {
    listFoundersMock.mockResolvedValue(FOUNDERS);
    const { container } = renderPage('SIMPLE');

    await waitFor(() => expect(screen.getByText('VAT Summary')).toBeInTheDocument());
    expect(screen.queryByText('Trial Balance')).not.toBeInTheDocument();
    expect(screen.queryByText('Check everything adds up')).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/trial balance/i);
  });

  it('the Simple-mode card list is gated by ACCOUNTING_ONLY_STATEMENT_ROUTES, not by a local guess', () => {
    // If the list ever grows, this page hides the new route too — the two
    // cannot drift, which is the whole point of consulting the constant.
    expect(ACCOUNTING_ONLY_STATEMENT_ROUTES).toContain('/reports/trial-balance');
    expect(isAccountingOnlyRoute('/reports/trial-balance')).toBe(true);
    expect(isAccountingOnlyRoute('/reports/balance-sheet')).toBe(false);
  });

  /**
   * W-5, and the sharpest form of it: §13.2 names the Income Statement
   * "Profit & Loss" for an Accounting reader, which is the name the legacy
   * Phase 1A card also carried. The index was therefore showing an
   * Accounting reader TWO CARDS WITH THE SAME TITLE, leading to two reports
   * that agree on net profit but structure it differently — one of them
   * captioning net sales as "Total Revenue".
   *
   * One question, one card. The route still resolves, by redirect, so
   * nothing that linked to it is broken.
   */
  it('offers exactly one report for what the business earned', async () => {
    listFoundersMock.mockResolvedValue(FOUNDERS);
    renderPage();

    await waitFor(() => expect(screen.getByText('VAT Summary')).toBeInTheDocument());
    expect(screen.getAllByText(term('incomeStatement', 'ACCOUNTING'))).toHaveLength(1);
  });

  it('the surviving card leads to the Income Statement, not to the retired report', async () => {
    listFoundersMock.mockResolvedValue(FOUNDERS);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('VAT Summary')).toBeInTheDocument());
    const card = screen.getByText(term('incomeStatement', 'ACCOUNTING')).closest('div.rounded-lg');
    await user.click(card!.querySelector('button')!);

    expect(screen.getByText('Income Statement Page')).toBeInTheDocument();
    expect(screen.queryByText('Retired Profit and Loss Page')).not.toBeInTheDocument();
  });

  it('shows one Equity Statement card per founder', async () => {
    listFoundersMock.mockResolvedValue(FOUNDERS);
    renderPage();

    await waitFor(() =>
      expect(screen.getByText('Abul Bashar Maruf — Equity Statement')).toBeInTheDocument(),
    );
    expect(screen.getByText('Mohiuddin R — Equity Statement')).toBeInTheDocument();
  });

  it('navigates to the Trial Balance report on click', async () => {
    listFoundersMock.mockResolvedValue(FOUNDERS);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Trial Balance')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'View' })[0]!);

    expect(screen.getByText('Trial Balance Page')).toBeInTheDocument();
  });

  it("navigates to a founder's Equity Statement report on click", async () => {
    listFoundersMock.mockResolvedValue(FOUNDERS);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() =>
      expect(screen.getByText('Abul Bashar Maruf — Equity Statement')).toBeInTheDocument(),
    );
    const card = screen.getByText('Abul Bashar Maruf — Equity Statement').closest('div.rounded-lg');
    const button = card?.querySelector('button');
    await user.click(button!);

    expect(screen.getByText('Founder Equity Page')).toBeInTheDocument();
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { BasisComparisonDto, BasisComparisonLineDto } from '@nfos/shared';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { BasisComparisonPage } from './basis-comparison-page.js';

const { getBasisComparisonMock } = vi.hoisted(() => ({ getBasisComparisonMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, reportsApi: { getBasisComparison: getBasisComparisonMock } };
});

const { useThemeMock } = vi.hoisted(() => ({ useThemeMock: vi.fn() }));
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});

/**
 * FR-156 — the screen that teaches the concept.
 *
 * The figures below are the API's own hand-computed fixture
 * (`test/services/report-service/basis/september-2044-ledger.ts`), so the two
 * suites describe the same period: accrual profit 20,000.00, cash profit
 * 10,000.00, and a difference of 10,000.00 explained by five named parts.
 *
 * What this suite is actually for is the two things a service test cannot
 * reach: that the page renders the SERVER's explanations rather than
 * inventing its own, and that it never computes a difference itself. The
 * second is asserted by giving it a reconciliation whose parts DO NOT add up
 * and checking the page still prints the server's total — a page that
 * recomputed would silently correct the server and hide a real defect.
 */

const money = /^৳/;

function line(overrides: Partial<BasisComparisonLineDto> = {}): BasisComparisonLineDto {
  return {
    label: 'Income',
    accrual: '100000.00',
    cash: '60000.00',
    difference: '40000.00',
    explanation:
      'The first column counts income when the work was done and invoiced. The second counts ' +
      'it only when the money actually arrived.',
    ...overrides,
  };
}

function comparison(overrides: Partial<BasisComparisonDto> = {}): BasisComparisonDto {
  return {
    header: {
      statement: 'INCOME_STATEMENT',
      title: 'Cash basis compared with accrual basis',
      basis: 'ACCRUAL',
      basisNote: 'Drawn from the books as they are kept.',
      asOf: null,
      comparativeAsOf: null,
      periodStart: '2044-09-01T00:00:00.000Z',
      periodEnd: '2044-09-30T23:59:59.999Z',
      comparativePeriodStart: null,
      comparativePeriodEnd: null,
      generatedAt: '2044-10-01T10:00:00.000Z',
    },
    periodStart: '2044-09-01T00:00:00.000Z',
    periodEnd: '2044-09-30T23:59:59.999Z',
    accrualStatement: null as never,
    cashStatement: null as never,
    lines: [
      line(),
      line({
        label: 'Costs',
        accrual: '80000.00',
        cash: '50000.00',
        difference: '30000.00',
        explanation: 'The first column counts a cost when you took it on; the second once paid.',
      }),
      line({
        label: 'Depreciation',
        accrual: '10000.00',
        cash: '0.00',
        difference: '10000.00',
        explanation:
          'Equipment loses value every month whether or not any money moves. This part of the ' +
          'gap never closes — it is not a difference of timing.',
      }),
      line({
        label: 'Profit',
        accrual: '20000.00',
        cash: '10000.00',
        difference: '10000.00',
        explanation: 'The two answers to "did the business make money this period".',
      }),
    ],
    netIncomeDifference: '10000.00',
    reconciliation: [
      line({
        label: 'Income invoiced but not yet received',
        difference: '100000.00',
        explanation: 'The money had not arrived by the end of the period.',
      }),
      line({
        label: 'Income received for other periods',
        difference: '-60000.00',
        explanation: 'Money that arrived in this period for work invoiced in a different one.',
      }),
      line({
        label: 'Costs incurred but not yet paid',
        difference: '-50000.00',
        explanation: 'The bill was still unpaid at the end of the period.',
      }),
      line({
        label: 'Costs paid for other periods',
        difference: '30000.00',
        explanation: 'Money paid out in this period for costs recorded in a different one.',
      }),
      line({
        label: 'Depreciation',
        difference: '-10000.00',
        explanation: 'No money moves for it at all, so this difference is permanent.',
      }),
    ],
    adjustments: {
      revenueRemoved: '100000.00',
      revenueAddedBack: '60000.00',
      expenseRemoved: '50000.00',
      expenseAddedBack: '30000.00',
      nonCashExpenseExcluded: '10000.00',
      notYetReTimed: '0.00',
      unattributed: '0.00',
    },
    notes: [
      'The two ways of counting differ by 10000.00 for this period. The rows below account for ' +
        'that figure exactly.',
    ],
    ...overrides,
  };
}

function renderPage(mode: 'SIMPLE' | 'ACCOUNTING' = 'SIMPLE') {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/reports/basis-comparison']}>
        <ModeProvider initialMode={mode}>
          <BasisComparisonPage />
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('BasisComparisonPage', () => {
  it('puts the same period in two columns, with the difference beside them', async () => {
    getBasisComparisonMock.mockResolvedValue(comparison());
    renderPage();

    const profit = await screen.findByRole('row', { name: /Profit/ });
    const cells = within(profit).getAllByRole('cell');
    expect(cells[0]).toHaveTextContent('৳ 20,000.00');
    expect(cells[1]).toHaveTextContent('৳ 10,000.00');
    expect(cells[2]).toHaveTextContent('৳ 10,000.00');
  });

  it("renders the server's explanation for every row, and invents none", async () => {
    // FR-156's actual requirement. Two columns and a gap is something a
    // founder can already get from two browser tabs; the sentence saying
    // what the gap IS is the part that teaches.
    getBasisComparisonMock.mockResolvedValue(comparison());
    renderPage();

    expect(
      await screen.findByText(/counts it only when the money actually arrived/),
    ).toBeInTheDocument();
    expect(screen.getByText(/it is not a difference of timing/)).toBeInTheDocument();
  });

  it('prints the total the server sent, even when the parts do not add up to it', async () => {
    // A6, asserted the only way it can be. The server's reconciliation sums
    // to 10,000.00; this one deliberately does not. A page that recomputed
    // the total would print 999.00 and silently correct a real defect out of
    // existence — the difference between a client that renders and one that
    // has an opinion.
    getBasisComparisonMock.mockResolvedValue(
      comparison({
        reconciliation: [line({ label: 'Only part of it', difference: '999.00' })],
        netIncomeDifference: '10000.00',
      }),
    );
    renderPage();

    const total = await screen.findByRole('row', { name: /Difference in profit/ });
    expect(within(total).getByRole('cell')).toHaveTextContent('৳ 10,000.00');
    expect(screen.getByText('৳ 999.00')).toBeInTheDocument();
  });

  it('re-asks the server when the period changes, rather than filtering what it has', async () => {
    const user = userEvent.setup();
    getBasisComparisonMock.mockResolvedValue(comparison());
    renderPage();
    await waitFor(() => expect(getBasisComparisonMock).toHaveBeenCalled());

    const from = screen.getByLabelText('From');
    await user.clear(from);
    await user.type(from, '2044-09-01');

    await waitFor(() =>
      expect(getBasisComparisonMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ startDate: '2044-09-01' }),
      ),
    );
    // No `basis` is ever sent: asking this endpoint for one basis is asking
    // it not to be itself, and the API refuses the parameter outright.
    expect(getBasisComparisonMock.mock.calls.every(([params]) => !('basis' in params))).toBe(true);
  });

  it('uses no accounting vocabulary anywhere on the page (V-01)', async () => {
    // This screen is FOR the reader who has never heard of accrual
    // accounting, so it does not hide behind Accounting mode — which means
    // every word on it has to survive the Simple-mode vocabulary rule. The
    // column headings say "when the work was done" and "when the money
    // moved" for exactly this reason.
    getBasisComparisonMock.mockResolvedValue(comparison());
    const { container } = renderPage('SIMPLE');
    await screen.findByRole('row', { name: /Profit/ });

    const violations = findTier1Violations(container);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });

  it('shows every money figure through the app formatter, never as a raw string', async () => {
    getBasisComparisonMock.mockResolvedValue(comparison());
    renderPage();

    const row = await screen.findByRole('row', { name: /Income invoiced but not yet received/ });
    expect(within(row).getByRole('cell').textContent).toMatch(money);
  });
});

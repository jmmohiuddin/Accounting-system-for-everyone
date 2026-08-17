import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type {
  IncomeStatementDto,
  IncomeStatementSectionDto,
  StatementFigureDto,
} from '@nfos/shared';
import { ModeProvider, periodRange } from '@/mode';
import { IncomeStatementPage } from './income-statement-page.js';

const { getIncomeStatementMock } = vi.hoisted(() => ({ getIncomeStatementMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, reportsApi: { getIncomeStatement: getIncomeStatementMock } };
});

const { useThemeMock } = vi.hoisted(() => ({ useThemeMock: vi.fn() }));
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});

const { downloadCsvMock } = vi.hoisted(() => ({ downloadCsvMock: vi.fn() }));
vi.mock('@/lib/csv-export.js', () => ({ downloadCsv: downloadCsvMock }));

function figure(value: string, comparativeValue: string | null = null): StatementFigureDto {
  const bracket = (v: string) => (v.startsWith('-') ? `(${v.slice(1)})` : v);
  const variance =
    comparativeValue === null ? null : (Number(value) - Number(comparativeValue)).toFixed(2);
  return {
    value,
    display: bracket(value),
    comparativeValue,
    comparativeDisplay: comparativeValue === null ? null : bracket(comparativeValue),
    variance,
    varianceDisplay: variance === null ? null : bracket(variance),
  };
}

/**
 * FR-11 added `depth` and `rolledUpFigure` to every statement line. Filled
 * in here rather than on each fixture line, so the fixtures keep saying
 * what they are about — a flat chart, where every line is a root.
 */
function section(
  title: string,
  lines: Omit<IncomeStatementSectionDto['lines'][number], 'depth' | 'rolledUpFigure'>[],
  total: StatementFigureDto,
): IncomeStatementSectionDto {
  return {
    title,
    lines: lines.map((line) => ({ ...line, depth: 0, rolledUpFigure: line.figure })),
    total,
  };
}

const COGS_NOTE =
  'No cost of goods sold — this business sells services, not goods, so there is no cost of ' +
  'sales to deduct and gross profit equals net sales.';
const TAX_NOTE =
  'Income tax expense has its own line whether or not a tax module is enabled (RS-12). A zero ' +
  'here means "not calculated", not "no tax is owed".';

function report(overrides: Partial<IncomeStatementDto> = {}): IncomeStatementDto {
  return {
    // Null, never an empty object: an accrual statement had no basis filter
    // applied to it, which is a different fact from a filter that changed
    // nothing (FR-155).
    cashBasis: null,
    header: {
      statement: 'INCOME_STATEMENT',
      title: 'Income Statement',
      basis: 'ACCRUAL',
      basisNote: 'Prepared on the accrual basis.',
      asOf: null,
      comparativeAsOf: null,
      periodStart: '2026-09-01T00:00:00.000Z',
      periodEnd: '2026-09-30T23:59:59.999Z',
      comparativePeriodStart: '2026-08-01T00:00:00.000Z',
      comparativePeriodEnd: '2026-08-31T23:59:59.999Z',
      generatedAt: '2026-10-01T10:00:00.000Z',
    },
    revenue: section(
      'Revenue',
      [
        {
          accountId: 'r1',
          accountCode: '4100',
          accountName: 'Sales',
          figure: figure('591300.00', '550000.00'),
        },
      ],
      figure('591300.00', '550000.00'),
    ),
    salesReturns: figure('0.00', '0.00'),
    salesDiscounts: figure('0.00', '0.00'),
    netSales: figure('591300.00', '550000.00'),
    netSalesNote: 'Net sales is gross sales less returns and less discounts.',
    costOfGoodsSold: section('Cost of Goods Sold', [], figure('0.00', '0.00')),
    cogsNote: COGS_NOTE,
    grossProfit: figure('591300.00', '550000.00'),
    grossProfitMarginPercent: '100.00',
    operatingExpenses: section(
      'Operating Expenses',
      [
        {
          accountId: 'e1',
          accountCode: '6100',
          accountName: 'Shop rent',
          figure: figure('35000.00', '35000.00'),
        },
      ],
      figure('122633.00', '113833.00'),
    ),
    operatingIncome: figure('468667.00', '436167.00'),
    otherIncome: section('Other Income', [], figure('0.00', '0.00')),
    otherExpenses: section('Other Expenses', [], figure('0.00', '0.00')),
    incomeBeforeTax: figure('468667.00', '436167.00'),
    incomeTaxExpense: figure('0.00', '0.00'),
    incomeTaxNote: TAX_NOTE,
    netIncome: figure('468667.00', '436167.00'),
    ...overrides,
  };
}

function renderPage(mode: 'SIMPLE' | 'ACCOUNTING' = 'SIMPLE') {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/reports/income-statement']}>
        <ModeProvider initialMode={mode}>
          <IncomeStatementPage />
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('IncomeStatementPage', () => {
  it('renders cogsNote and incomeTaxNote instead of an empty section', async () => {
    getIncomeStatementMock.mockResolvedValue(report());
    renderPage();

    // Verbatim, not summarised away: the wording is what stops a zero being
    // read as "no cost" or as "no tax is owed".
    await waitFor(() => expect(screen.getByText(COGS_NOTE)).toBeInTheDocument());
    expect(screen.getByText(TAX_NOTE)).toBeInTheDocument();

    // And the empty section itself is genuinely absent — an empty section
    // reads as missing data rather than as the absence of a cost.
    expect(screen.queryByRole('columnheader', { name: 'Cost of Goods Sold' })).toBeNull();
  });

  it('states basis and period in the header, and the timestamp in the footer (INV-18)', async () => {
    getIncomeStatementMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByText(
          /For the period 1 September 2026 to 30 September 2026 · When the work happened/,
        ),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText('Generated 1 October 2026 at 10:00 UTC.')).toBeInTheDocument();
  });

  it('N-03a: the change column is signed while balances keep their parentheses', async () => {
    getIncomeStatementMock.mockResolvedValue(
      report({
        // A loss for the month, and a fall against the comparative.
        netIncome: figure('-50000.00', '20000.00'),
      }),
    );
    renderPage();

    await waitFor(() => expect(screen.getByText('(৳ 50,000.00)')).toBeInTheDocument());
    // C-01: the loss is not red and not signed — it is a fact in brackets.
    expect(screen.getByText('-৳ 70,000.00')).toBeInTheDocument();
    expect(screen.queryByText('(৳ 70,000.00)')).not.toBeInTheDocument();
  });

  it('N-06/N-07: the margin carries one decimal, and says "not meaningful" when it cannot be computed', async () => {
    getIncomeStatementMock.mockResolvedValue(report());
    renderPage();
    await waitFor(() => expect(screen.getByText(/^100\.0%/)).toBeInTheDocument());

    getIncomeStatementMock.mockResolvedValue(report({ grossProfitMarginPercent: null }));
    renderPage();
    await waitFor(() => expect(screen.getAllByText(/not meaningful/).length).toBeGreaterThan(0));
  });

  it('speaks Simple vocabulary by default and Accounting vocabulary on request (D4)', async () => {
    getIncomeStatementMock.mockResolvedValue(report());
    const simple = renderPage('SIMPLE');
    await waitFor(() => expect(screen.getByText('Left after cost')).toBeInTheDocument());
    expect(screen.getByText('Running costs')).toBeInTheDocument();
    simple.unmount();

    renderPage('ACCOUNTING');
    await waitFor(() => expect(screen.getByText('Gross Profit')).toBeInTheDocument());
    expect(screen.getByText('Operating Expenses')).toBeInTheDocument();
  });
});

describe('IncomeStatementPage — periods, export and guidance', () => {
  /**
   * FR-152's presets. The value asserted here is not the button but WHERE
   * its dates come from: `periodRange` in the mode system owns the one
   * definition of "last month", and a page that worked the dates out for
   * itself would be the second definition — the one that disagrees at the
   * turn of a year or on a 31st.
   */
  it('FR-152: a preset asks the backend for the range the app defines, not its own', async () => {
    getIncomeStatementMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(getIncomeStatementMock).toHaveBeenCalled());
    getIncomeStatementMock.mockClear();

    await user.click(screen.getByRole('button', { name: 'Last month' }));

    const expected = periodRange('LAST_MONTH', new Date());
    await waitFor(() =>
      expect(getIncomeStatementMock).toHaveBeenCalledWith(
        expect.objectContaining({ startDate: expected.from, endDate: expected.to }),
      ),
    );
    expect(screen.getByLabelText('From')).toHaveValue(expected.from);
    expect(screen.getByLabelText('To')).toHaveValue(expected.to);
  });

  it('offers no "all time" preset — a statement with no start date is not a statement', () => {
    getIncomeStatementMock.mockResolvedValue(report());
    renderPage();

    expect(screen.queryByRole('button', { name: 'All time' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'This quarter' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'This year' })).toBeInTheDocument();
  });

  it('FR-157: exports the rows the table shows, comparative and change included', async () => {
    getIncomeStatementMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage('ACCOUNTING');

    await waitFor(() => expect(screen.getByText('Gross Profit')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    const [filename, headers, rows] = downloadCsvMock.mock.calls.at(-1) as [
      string,
      string[],
      string[][],
    ];

    expect(filename).toBe('income-statement-2026-09-01-to-2026-09-30.csv');
    expect(headers.slice(0, 4)).toEqual(['Section', 'Code', 'Line', 'Level']);
    expect(headers).toHaveLength(7); // + period, comparative, change

    // The figures are the backend's own values, unbracketed and signed.
    const netIncome = rows.find((row) => row[2] === 'Net Income');
    expect(netIncome?.[3]).toBe('Total');
    expect(netIncome?.[4]).toBe('468667.00');
    expect(netIncome?.[5]).toBe('436167.00');
    expect(netIncome?.[6]).toBe('32500.00');
  });

  it('FR-185: offers "how to read this", closed by default', async () => {
    getIncomeStatementMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText('Left after cost')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /How to read this/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  // ── FR-155: the basis toggle ──────────────────────────────────────────

  it('asks the server for the basis the reader chose, and never re-labels the old figures', async () => {
    const user = userEvent.setup();
    getIncomeStatementMock.mockResolvedValue(report());
    renderPage('ACCOUNTING');
    await waitFor(() => expect(getIncomeStatementMock).toHaveBeenCalled());

    // A radiogroup, not two toggles — switching these changes every figure
    // on the screen, so the options have to read as mutually exclusive.
    const group = screen.getByRole('radiogroup', { name: 'Count income and costs' });
    await user.click(within(group).getByRole('radio', { name: 'When the money moved' }));

    // The whole statement is re-fetched. The client does not filter, re-time
    // or re-label anything it already has — it cannot, and must not try
    // (A6).
    await waitFor(() =>
      expect(getIncomeStatementMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ basis: 'CASH' }),
      ),
    );
  });

  it('defaults to counting when the work was done', async () => {
    getIncomeStatementMock.mockResolvedValue(report());
    renderPage('ACCOUNTING');

    await waitFor(() =>
      expect(getIncomeStatementMock).toHaveBeenCalledWith(
        expect.objectContaining({ basis: 'ACCRUAL' }),
      ),
    );
  });

  it('shows what the basis change did — and nothing at all on an accrual statement', async () => {
    getIncomeStatementMock.mockResolvedValue(report());
    const { unmount } = renderPage('ACCOUNTING');

    // `cashBasis` is null on an accrual statement: no filter ran, which is a
    // different fact from a filter that changed nothing. The panel must be
    // absent, not a table of zeroes.
    await waitFor(() => expect(screen.getByText(COGS_NOTE)).toBeInTheDocument());
    expect(screen.queryByText('What counting by money moved changed')).not.toBeInTheDocument();
    unmount();

    getIncomeStatementMock.mockResolvedValue(
      report({
        header: { ...report().header, basis: 'CASH', basisNote: 'Counted when the money moved.' },
        grossProfitMarginPercent: null,
        cashBasis: {
          adjustments: {
            revenueRemoved: '100000.00',
            revenueAddedBack: '60000.00',
            expenseRemoved: '50000.00',
            expenseAddedBack: '30000.00',
            nonCashExpenseExcluded: '10000.00',
            notYetReTimed: '0.00',
            unattributed: '0.00',
          },
          notes: ['There is no gross profit line on a cash basis, and that is not an omission.'],
        },
      }),
    );
    renderPage('ACCOUNTING');

    expect(await screen.findByText('What counting by money moved changed')).toBeInTheDocument();
    // Grouped the Bangladeshi way by `formatMoney`, which is the app's
    // convention and not this test's to second-guess.
    expect(screen.getByText('৳ 1,00,000.00')).toBeInTheDocument();
    expect(screen.getByText(/no gross profit line on a cash basis/)).toBeInTheDocument();
  });
});

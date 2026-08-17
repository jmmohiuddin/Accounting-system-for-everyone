import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { BalanceSheetDto, BalanceSheetSectionDto, StatementFigureDto } from '@nfos/shared';
import { ModeProvider } from '@/mode';
import { BalanceSheetPage } from './balance-sheet-page.js';

const { getBalanceSheetMock } = vi.hoisted(() => ({ getBalanceSheetMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, reportsApi: { getBalanceSheet: getBalanceSheetMock } };
});

const { useThemeMock } = vi.hoisted(() => ({ useThemeMock: vi.fn() }));
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});

const { downloadCsvMock } = vi.hoisted(() => ({ downloadCsvMock: vi.fn() }));
vi.mock('@/lib/csv-export.js', () => ({ downloadCsv: downloadCsvMock }));

/** The backend's own presentation: `display` already parenthesised,
 * `value` plain and signed. */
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
 * FR-11 added `depth` and `rolledUpFigure` to every statement line. They
 * are filled in here rather than on each fixture line so the fixtures below
 * keep saying what they are about — a flat chart, where every line is a
 * root and its rollup is itself.
 */
function section(
  title: string,
  lines: Omit<BalanceSheetSectionDto['lines'][number], 'depth' | 'rolledUpFigure'>[],
  total: StatementFigureDto,
): BalanceSheetSectionDto {
  return {
    title,
    lines: lines.map((line) => ({ ...line, depth: 0, rolledUpFigure: line.figure })),
    total,
  };
}

// ── The Rafiq Electronics figures from Document 7 §22's rebuilt dataset:
// 21,15,465 = 7,73,367 + 13,42,098. The test asserts that arithmetic
// itself, so a fixture that stopped balancing would fail here rather than
// quietly proving that the page renders three unrelated numbers.
const ASSETS = '2115465.00';
const LIABILITIES = '773367.00';
const EQUITY = '1342098.00';

function report(overrides: Partial<BalanceSheetDto> = {}): BalanceSheetDto {
  return {
    header: {
      statement: 'BALANCE_SHEET',
      title: 'Balance Sheet',
      basis: 'ACCRUAL',
      basisNote: 'Prepared on the accrual basis.',
      asOf: '2026-09-30T23:59:59.999Z',
      comparativeAsOf: '2026-06-30T23:59:59.999Z',
      periodStart: null,
      periodEnd: null,
      comparativePeriodStart: null,
      comparativePeriodEnd: null,
      generatedAt: '2026-10-01T10:00:00.000Z',
    },
    currentAssets: section(
      'Current Assets',
      [
        {
          accountId: 'a1',
          accountCode: '1100',
          accountName: 'Bank, bKash and cash',
          figure: figure('470500.00', '388000.00'),
          grossFigure: figure('470500.00', '388000.00'),
          contraLines: [],
          placement: 'CLASSIFIED',
        },
      ],
      figure('1328965.00', '1258000.00'),
    ),
    nonCurrentAssets: section(
      'Non-Current Assets',
      [
        {
          accountId: 'a2',
          accountCode: '1500',
          accountName: 'Equipment',
          figure: figure('786500.00', '836000.00'),
          grossFigure: figure('1215500.00', '1207000.00'),
          contraLines: [
            {
              accountId: 'a3',
              accountCode: '1590',
              accountName: 'Written off so far',
              figure: figure('-429000.00', '-371000.00'),
            },
          ],
          placement: 'CLASSIFIED',
        },
      ],
      figure('786500.00', '836000.00'),
    ),
    totalAssets: figure(ASSETS, '2094000.00'),
    currentLiabilities: section(
      'Current Liabilities',
      [
        {
          accountId: 'l1',
          accountCode: '2100',
          accountName: 'Money you owe suppliers',
          figure: figure('226000.00', '310000.00'),
          grossFigure: figure('226000.00', '310000.00'),
          contraLines: [],
          placement: 'CLASSIFIED',
        },
      ],
      figure('393367.00', '467300.00'),
    ),
    longTermLiabilities: section(
      'Long-Term Liabilities',
      [
        {
          accountId: null,
          accountCode: null,
          accountName: 'Loan — due later',
          figure: figure('380000.00', '440000.00'),
          grossFigure: figure('380000.00', '440000.00'),
          contraLines: [],
          placement: 'LOAN_SPLIT',
        },
      ],
      figure('380000.00', '440000.00'),
    ),
    totalLiabilities: figure(LIABILITIES, '907300.00'),
    loans: {
      available: false,
      currentPortion: figure('0.00'),
      longTermPortion: figure('380000.00'),
      total: figure('380000.00'),
      note: 'The loan register could not supply a current-vs-long-term split for this date.',
    },
    equity: section(
      "Owners' Equity",
      [
        {
          accountId: 'e1',
          accountCode: '3100',
          accountName: 'What you put in',
          figure: figure('1000000.00', '1000000.00'),
          grossFigure: figure('1000000.00', '1000000.00'),
          contraLines: [],
          placement: 'CLASSIFIED',
        },
      ],
      figure(EQUITY, '1186700.00'),
    ),
    retainedEarningsBlock: figure('342098.00'),
    totalEquity: figure(EQUITY, '1186700.00'),
    totalLiabilitiesAndEquity: figure(ASSETS, '2094000.00'),
    equation: {
      label: 'The accounting equation',
      left: { value: ASSETS, display: ASSETS },
      leftLabel: 'Total assets',
      right: { value: ASSETS, display: ASSETS },
      rightLabel: 'Total liabilities and equity',
      difference: { value: '0.00', display: '0.00' },
      agrees: true,
      verdict:
        'Balances. Total assets of 2115465.00 equal total liabilities and equity of 2115465.00.',
    },
    cashTieOut: {
      label: 'Cash agrees with the money locations',
      left: { value: '470500.00', display: '470500.00' },
      leftLabel: 'Cash on this statement',
      right: { value: '470500.00', display: '470500.00' },
      rightLabel: 'Sum of the money locations',
      difference: { value: '0.00', display: '0.00' },
      agrees: true,
      verdict: 'Agrees. The 470500.00 of cash shown above is the same money.',
    },
    ...overrides,
  };
}

function renderPage(mode: 'SIMPLE' | 'ACCOUNTING' = 'SIMPLE') {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/reports/balance-sheet']}>
        <ModeProvider initialMode={mode}>
          <BalanceSheetPage />
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('BalanceSheetPage', () => {
  it('asserts the accounting equation IN WORDS, with both sides matching (§7.2, INV-02)', async () => {
    getBalanceSheetMock.mockResolvedValue(report());
    renderPage();

    // The equation, written out — the reader is never asked to add two
    // totals themselves to check the report is sound.
    await waitFor(() =>
      expect(
        screen.getByText('৳ 21,15,465.00 = ৳ 7,73,367.00 + ৳ 13,42,098.00'),
      ).toBeInTheDocument(),
    );

    // And in words, not only as figures.
    expect(screen.getByText(/equals .* plus /i, { selector: 'p' })).toHaveTextContent(
      "Total — what you own equals Total — what you owe plus Total — what's left.",
    );

    // The two sides genuinely match: this is arithmetic on the FIXTURE,
    // not on the page — the page must never compute a figure, and the test
    // must never pass on three unrelated numbers that happen to render.
    expect(Number(LIABILITIES) + Number(EQUITY)).toBe(Number(ASSETS));

    // The backend's own verdict, verbatim.
    expect(screen.getByText(/^Balances\./)).toBeInTheDocument();
  });

  it('states the basis and the as-at date in the header, and the timestamp in the footer (INV-18, P-03)', async () => {
    getBalanceSheetMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      // §7.3: long form in a header, and never a relative time.
      expect(
        screen.getByText(/As at 30 September 2026 · When the work happened/),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText('Generated 1 October 2026 at 10:00 UTC.')).toBeInTheDocument();
    expect(screen.getByText('Confidential — founders only.')).toBeInTheDocument();
  });

  it('N-03 vs N-03a: balances are parenthesised while the change column is signed', async () => {
    getBalanceSheetMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText('Equipment, at cost')).toBeInTheDocument());

    // A negative BALANCE — accumulated depreciation — in parentheses.
    expect(screen.getByText('(৳ 4,29,000.00)')).toBeInTheDocument();

    // A DECREASE in the change column — signed, not bracketed. 4,40,000
    // down to 3,80,000 is a fall of 60,000.
    // The line and its section total both move by the same 60,000.
    expect(screen.getAllByText('-৳ 60,000.00').length).toBeGreaterThan(0);
    expect(screen.queryByText('(৳ 60,000.00)')).not.toBeInTheDocument();

    // And an increase carries its plus sign: 3,88,000 → 4,70,500.
    expect(screen.getByText('+৳ 82,500.00')).toBeInTheDocument();
  });

  it('T-06: accumulated depreciation is indented beneath the cost it belongs to', async () => {
    getBalanceSheetMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText('Equipment, at cost')).toBeInTheDocument());
    expect(screen.getByText('Written off so far').className).toContain('pl-[calc(0.5rem+22px)]');
    expect(screen.getByText('Equipment, net')).toBeInTheDocument();
  });

  it('FR-151: states the loan-split limitation in words rather than showing an unsplit loan as long-term without comment', async () => {
    getBalanceSheetMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByText(
          'The loan register could not supply a current-vs-long-term split for this date.',
        ),
      ).toBeInTheDocument(),
    );
  });

  it('renders the same figures in Accounting mode, with the standard captions (D4 / RS-08)', async () => {
    getBalanceSheetMock.mockResolvedValue(report());
    renderPage('ACCOUNTING');

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Balance Sheet' })).toBeInTheDocument(),
    );
    expect(screen.getByText('Total Assets')).toBeInTheDocument();
    // Same figure, different word.
    expect(screen.getByText('৳ 21,15,465.00 = ৳ 7,73,367.00 + ৳ 13,42,098.00')).toBeInTheDocument();
    // §2.1: account codes appear only here.
    expect(screen.getByText('1100')).toBeInTheDocument();
  });

  it('C-03: a broken equation states what failed, and is not left to a colour', async () => {
    getBalanceSheetMock.mockResolvedValue(
      report({
        equation: {
          label: 'The accounting equation',
          left: { value: ASSETS, display: ASSETS },
          leftLabel: 'Total assets',
          right: { value: '2000000.00', display: '2000000.00' },
          rightLabel: 'Total liabilities and equity',
          difference: { value: '115465.00', display: '115465.00' },
          agrees: false,
          verdict: 'DOES NOT BALANCE. Total assets differ from total liabilities and equity.',
        },
      }),
    );
    renderPage();

    await waitFor(() => expect(screen.getByText(/^DOES NOT BALANCE\./)).toBeInTheDocument());
  });
});

describe('BalanceSheetPage — comparative, export and guidance', () => {
  /**
   * FR-150's comparative column and the variance beside it. Both ends are
   * asserted — the column headers in order, and a figure in each — because
   * a comparative that renders its header and no figures looks fine in a
   * screenshot and is useless on paper.
   */
  it('FR-150: shows the comparative to the right of the current date, then the change', async () => {
    getBalanceSheetMock.mockResolvedValue(report());
    const { container } = renderPage();

    await waitFor(() => expect(screen.getByText('Bank, bKash and cash')).toBeInTheDocument());

    // §7.2's order: current period, then the comparative to its RIGHT, then
    // the change LAST. The month abbreviation is left to the platform's
    // date data ("Sep" or "Sept" by CLDR version); the order is the rule.
    const headers = [...container.querySelectorAll('thead th')].map((th) => th.textContent);
    expect(headers).toHaveLength(4);
    expect(headers[0]).toBe('');
    expect(headers[1]).toMatch(/^30 Sept? 2026$/);
    expect(headers[2]).toMatch(/^30 Jun 2026$/);
    expect(headers[3]).toBe('Change');

    // 4,70,500 now against 3,88,000 then, a rise of 82,500.
    expect(screen.getByText('৳ 4,70,500.00')).toBeInTheDocument();
    expect(screen.getByText('৳ 3,88,000.00')).toBeInTheDocument();
    expect(screen.getByText('+৳ 82,500.00')).toBeInTheDocument();
  });

  it('FR-157: exports the rows the table shows, as values a spreadsheet can add up', async () => {
    getBalanceSheetMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage('ACCOUNTING');

    await waitFor(() => expect(screen.getByText('Bank, bKash and cash')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    const [filename, headers, rows] = downloadCsvMock.mock.calls.at(-1) as [
      string,
      string[],
      string[][],
    ];

    expect(filename).toBe('balance-sheet-2026-09-30.csv');
    // The file's money columns are the screen's money columns, in order.
    expect(headers.slice(0, 4)).toEqual(['Section', 'Code', 'Line', 'Level']);
    expect(headers[4]).toMatch(/^30 Sept? 2026$/);
    expect(headers[5]).toMatch(/^30 Jun 2026$/);
    expect(headers[6]).toBe('Change');

    // Plain signed values, never the parenthesised display string: a
    // spreadsheet reads "(4290.00)" as text and "-429000.00" as a number.
    const contra = rows.find((row) => row[2] === 'Written off so far');
    expect(contra?.[4]).toBe('-429000.00');

    // The Level column is what stops a reader summing the amount column and
    // getting roughly double: a total looks exactly like a line otherwise.
    const total = rows.find((row) => row[2] === 'Total Assets');
    expect(total?.[3]).toBe('Total');
  });

  it('§2.1: the exported file carries account codes only where the screen does', async () => {
    getBalanceSheetMock.mockResolvedValue(report());
    const user = userEvent.setup();
    // §13.3 names exports explicitly ("including … PDF exports"), and the
    // Tier 1 DOM guard cannot see a downloaded file.
    const simple = renderPage('SIMPLE');

    await waitFor(() => expect(screen.getByText('Bank, bKash and cash')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    const headers = downloadCsvMock.mock.calls.at(-1)?.[1] as string[];
    expect(headers).not.toContain('Code');
    const rows = downloadCsvMock.mock.calls.at(-1)?.[2] as string[][];
    expect(rows.flat()).not.toContain('1100');
    simple.unmount();
  });

  it('FR-185: offers "how to read this", closed by default', async () => {
    getBalanceSheetMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText('Bank, bKash and cash')).toBeInTheDocument());
    const trigger = screen.getByRole('button', { name: /How to read this/ });
    // §14: explain once and get out of the way.
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });
});

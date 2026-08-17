import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { RatioDto, RatioReportDto, RatioTrendReportDto } from '@nfos/shared';
import { ModeProvider, describeTier1Violations, findTier1Violations, type Mode } from '@/mode';
import { installLocalStorageStub } from '@/mode/test-local-storage.js';
import { NOT_MEANINGFUL } from '@/lib/format-money.js';
import { RatiosPage } from './ratios-page.js';

installLocalStorageStub();

const { getRatiosMock, getRatioTrendMock } = vi.hoisted(() => ({
  getRatiosMock: vi.fn(),
  getRatioTrendMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, ratiosApi: { getRatios: getRatiosMock, getRatioTrend: getRatioTrendMock } };
});

const { downloadCsvMock } = vi.hoisted(() => ({ downloadCsvMock: vi.fn() }));
vi.mock('@/lib/csv-export.js', () => ({ downloadCsv: downloadCsvMock }));

/**
 * The ratio screen (M17, FR-160…FR-166).
 *
 * Everything asserted here is a string the SERVER produced. That is the
 * point of the suite as much as of the page: if a future change starts
 * computing a ratio in the browser, these fixtures — whose `display`
 * strings deliberately do not match their `value` strings in one case
 * below — will show it, because the screen would stop rendering what it
 * was given.
 */

function ratio(overrides: Partial<RatioDto> & Pick<RatioDto, 'key' | 'name'>): RatioDto {
  return {
    plainName: `Plain ${overrides.name}`,
    category: 'LIQUIDITY',
    unit: 'RATIO',
    formula: 'Something ÷ something else',
    inputs: [
      {
        label: 'What you own that turns into money within a year',
        value: '500000.00',
        display: '500000.00',
        source: 'BALANCE_SHEET',
        moment: 'CLOSING',
        statementLine: 'Total current assets',
        endpoints: null,
      },
      {
        label: 'What you owe within a year',
        value: '200000.00',
        display: '200000.00',
        source: 'BALANCE_SHEET',
        moment: 'CLOSING',
        statementLine: 'Total current liabilities',
        endpoints: null,
      },
    ],
    value: '2.50',
    display: '2.50',
    reading: 'What you own covers what you owe 2.50 times over.',
    limitation: 'A high number is not automatically good; idle money pushes it up.',
    unavailable: null,
    presented: true,
    ...overrides,
  };
}

const NOT_MEANINGFUL_RATIO = ratio({
  key: 'DEBT_TO_EQUITY',
  name: 'Debt-to-Equity Ratio',
  category: 'LEVERAGE',
  value: null,
  display: null,
  reading: null,
  presented: false,
  unavailable: {
    code: 'NEGATIVE_DENOMINATOR',
    label: 'not meaningful',
    sentence:
      "The owners' share is below zero: the business owes more than it owns. Dividing by a " +
      'negative would reverse the reading.',
  },
});

const NO_INVENTORY_RATIO = ratio({
  key: 'INVENTORY_TURNOVER',
  name: 'Inventory Turnover',
  category: 'ACTIVITY',
  unit: 'TIMES',
  value: null,
  display: null,
  reading: null,
  presented: false,
  unavailable: {
    code: 'NO_INVENTORY_TRACKED',
    label: 'no inventory is tracked',
    sentence:
      'This business does not keep stock, so there is nothing to sell through and be replaced.',
  },
});

const AVERAGED_RATIO = ratio({
  key: 'RETURN_ON_ASSETS',
  name: 'Return on Assets',
  category: 'PROFITABILITY',
  unit: 'PERCENT',
  value: '20.0',
  display: '20.0%',
  reading: 'Everything the business owned earned 20.0% of its own value over this period.',
  inputs: [
    {
      label: 'Profit for the period',
      value: '160000.00',
      display: '160000.00',
      source: 'INCOME_STATEMENT',
      moment: 'PERIOD',
      statementLine: 'Net income',
      endpoints: null,
    },
    {
      label: 'Average of what you own',
      value: '800000.00',
      display: '800000.00',
      source: 'BALANCE_SHEET',
      moment: 'NONE',
      statementLine: 'Total assets',
      endpoints: {
        openingLabel: 'What you own at the start',
        opening: '700000.00',
        openingDisplay: '700000.00',
        closingLabel: 'What you own at the end',
        closing: '900000.00',
        closingDisplay: '900000.00',
      },
    },
  ],
});

function report(overrides: Partial<RatioReportDto> = {}): RatioReportDto {
  return {
    periodStart: '2026-01-01T00:00:00.000Z',
    periodEnd: '2026-12-31T23:59:59.999Z',
    asOf: '2026-12-31T23:59:59.999Z',
    openingAsOf: '2025-12-31T23:59:59.999Z',
    basis: 'ACCRUAL',
    basisNote: 'These count income and costs in the period the work happened.',
    generatedAt: '2027-01-02T09:00:00.000Z',
    ratios: [
      ratio({ key: 'CURRENT_RATIO', name: 'Current Ratio' }),
      AVERAGED_RATIO,
      NOT_MEANINGFUL_RATIO,
      NO_INVENTORY_RATIO,
    ],
    leverage: {
      heading: 'Borrowing: what it gives and what it costs',
      upside:
        'Borrowing lets a business control more than the owners paid for, so the same profit ' +
        'on a smaller owner stake is a larger return to them.',
      downside:
        'The same borrowing works in reverse. What is owed falls due on its dates whether or ' +
        'not the month went well, and a loss lands on the owners alone.',
      worked: 'On your own figures: 0.40 of every 1.00 the business owns is funded by borrowing.',
    },
    notes: ['A ratio is a question, not a verdict.'],
    ...overrides,
  };
}

const emptyTrend: RatioTrendReportDto = { generatedAt: '2027-01-02T09:00:00.000Z', points: [] };

function renderPage(mode: Mode = 'ACCOUNTING') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ModeProvider initialMode={mode}>
        <MemoryRouter>
          <RatiosPage />
        </MemoryRouter>
      </ModeProvider>
    </QueryClientProvider>,
  );
}

function cardFor(name: string): HTMLElement {
  return screen.getByRole('heading', { name }).closest('article') as HTMLElement;
}

describe('the ratio screen — PRD §28, five parts or none', () => {
  it('renders the value, the formula, the inputs, the reading and the limitation together', async () => {
    getRatiosMock.mockResolvedValue(report());
    renderPage();

    const card = await screen.findByRole('heading', { name: 'Current Ratio' });
    const article = card.closest('article') as HTMLElement;

    expect(within(article).getByText('2.50')).toBeInTheDocument();
    expect(within(article).getByText('Something ÷ something else')).toBeInTheDocument();
    expect(
      within(article).getByText('What you own covers what you owe 2.50 times over.'),
    ).toBeInTheDocument();
    expect(
      within(article).getByText(/A high number is not automatically good/),
    ).toBeInTheDocument();
    expect(
      within(article).getByText('What you own that turns into money within a year'),
    ).toBeInTheDocument();
  });

  it('an unavailable ratio still carries its formula, its inputs and its limitation', async () => {
    getRatiosMock.mockResolvedValue(report());
    renderPage();

    await screen.findByRole('heading', { name: 'Current Ratio' });
    const article = cardFor('Debt-to-Equity Ratio');

    expect(within(article).getByText('Something ÷ something else')).toBeInTheDocument();
    expect(
      within(article).getByText(/A high number is not automatically good/),
    ).toBeInTheDocument();
    expect(within(article).getByText(/below zero/)).toBeInTheDocument();
  });
});

describe('FR-164 — what the screen shows when there is no number', () => {
  it('renders the words, never a zero, an infinity or a blank', async () => {
    getRatiosMock.mockResolvedValue(report());
    renderPage();

    await screen.findByRole('heading', { name: 'Current Ratio' });
    const article = cardFor('Debt-to-Equity Ratio');

    expect(within(article).getByTestId('unavailable-DEBT_TO_EQUITY')).toHaveTextContent(
      'not meaningful',
    );
    expect(article.textContent).not.toContain('Infinity');
    expect(article.textContent).not.toContain('NaN');
  });

  it('uses the same words for "cannot be computed" that the rest of the app uses', async () => {
    // The API writes this string and `format-money.ts` names it. If the two
    // ever drift, one screen says "not meaningful" and another says
    // something else about the same fact.
    expect(NOT_MEANINGFUL_RATIO.unavailable!.label).toBe(NOT_MEANINGFUL);
  });

  it('keeps "no inventory is tracked" distinct from "not meaningful"', async () => {
    getRatiosMock.mockResolvedValue(report());
    renderPage();

    await screen.findByRole('heading', { name: 'Current Ratio' });
    const stock = cardFor('Inventory Turnover');

    expect(within(stock).getByTestId('unavailable-INVENTORY_TURNOVER')).toHaveTextContent(
      'no inventory is tracked',
    );
    // The distinction the requirement turns on: one says the sum cannot be
    // done, the other says the question is not about this business.
    expect(within(stock).queryByText(NOT_MEANINGFUL)).not.toBeInTheDocument();
    expect(within(stock).getByText(/does not keep stock/)).toBeInTheDocument();
  });
});

describe('FR-161 / FR-165 — the inputs are traceable and averages show their endpoints', () => {
  it('links a Balance Sheet input to that statement at the ratio own date', async () => {
    getRatiosMock.mockResolvedValue(report());
    renderPage();

    await screen.findByRole('heading', { name: 'Current Ratio' });
    const link = within(cardFor('Current Ratio')).getByRole('link', {
      name: 'What you own that turns into money within a year',
    });
    expect(link).toHaveAttribute('href', '/reports/balance-sheet?asOf=2026-12-31');
  });

  it('links an Income Statement input to the period the ratio covers', async () => {
    getRatiosMock.mockResolvedValue(report());
    renderPage();

    await screen.findByRole('heading', { name: 'Current Ratio' });
    const link = within(cardFor('Return on Assets')).getByRole('link', {
      name: 'Profit for the period',
    });
    expect(link).toHaveAttribute(
      'href',
      '/reports/income-statement?startDate=2026-01-01&endDate=2026-12-31',
    );
  });

  it('shows both endpoints of an average, each linking to its own date', async () => {
    getRatiosMock.mockResolvedValue(report());
    renderPage();

    await screen.findByRole('heading', { name: 'Current Ratio' });
    const article = cardFor('Return on Assets');

    const opening = within(article).getByRole('link', { name: 'What you own at the start' });
    const closing = within(article).getByRole('link', { name: 'What you own at the end' });
    expect(opening).toHaveAttribute('href', '/reports/balance-sheet?asOf=2025-12-31');
    expect(closing).toHaveAttribute('href', '/reports/balance-sheet?asOf=2026-12-31');
    expect(within(article).getByText('৳ 7,00,000.00')).toBeInTheDocument();
    expect(within(article).getByText('৳ 9,00,000.00')).toBeInTheDocument();
  });
});

describe('FR-166 — both sides of the leverage trade-off', () => {
  it('renders the upside and the downside, and never "less debt is better"', async () => {
    getRatiosMock.mockResolvedValue(report());
    renderPage();

    const section = (await screen.findByRole('region', {
      name: 'Borrowing: what it gives and what it costs',
    })) as HTMLElement;
    expect(within(section).getByText(/larger return to them/)).toBeInTheDocument();
    expect(within(section).getByText(/works in reverse/)).toBeInTheDocument();
    expect(section.textContent?.toLowerCase()).not.toContain('less debt is better');
  });
});

describe('C-01 — nothing is coloured by its value', () => {
  it('a value and a "not meaningful" carry no success or destructive styling', async () => {
    getRatiosMock.mockResolvedValue(report());
    renderPage();

    await screen.findByRole('heading', { name: 'Current Ratio' });
    const value = within(cardFor('Current Ratio')).getByText('2.50');
    const missing = within(cardFor('Debt-to-Equity Ratio')).getByTestId(
      'unavailable-DEBT_TO_EQUITY',
    );

    for (const element of [value, missing]) {
      const classes = element.className;
      expect(classes).not.toMatch(/text-(red|green|emerald|destructive|success)/);
    }
  });
});

describe('V-01 — the screen is readable in Simple mode', () => {
  it('speaks the plain vocabulary and carries no Tier 1 term', async () => {
    getRatiosMock.mockResolvedValue(report());
    const { container } = renderPage('SIMPLE');

    await screen.findByRole('heading', { name: 'Plain Current Ratio' });
    expect(screen.getByRole('heading', { name: 'How the business is doing' })).toBeInTheDocument();

    const violations = findTier1Violations(container);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});

describe('FR-163 — the trend is fetched only when asked for', () => {
  it('does not request twelve periods of statements on load', async () => {
    getRatiosMock.mockResolvedValue(report());
    getRatioTrendMock.mockResolvedValue(emptyTrend);
    renderPage();

    await screen.findByRole('heading', { name: 'Current Ratio' });
    expect(getRatioTrendMock).not.toHaveBeenCalled();
  });

  it('requests it once the reader opens it', async () => {
    getRatiosMock.mockResolvedValue(report());
    getRatioTrendMock.mockResolvedValue(emptyTrend);
    renderPage();

    await screen.findByRole('heading', { name: 'Current Ratio' });
    await userEvent.click(screen.getByRole('button', { name: /Show the last twelve periods/ }));
    expect(getRatioTrendMock).toHaveBeenCalled();
  });
});

describe('RS-04 — the export carries the words as well as the figures', () => {
  it('exports the reason for an unavailable ratio rather than an empty cell', async () => {
    getRatiosMock.mockResolvedValue(report());
    renderPage();

    await screen.findByRole('heading', { name: 'Current Ratio' });
    await userEvent.click(screen.getByRole('button', { name: /Export CSV/ }));

    expect(downloadCsvMock).toHaveBeenCalled();
    const [, headers, rows] = downloadCsvMock.mock.calls.at(-1)!;
    expect(headers).toContain('What it does not say');
    const stockRow = (rows as string[][]).find((row) => row[0] === 'Inventory Turnover')!;
    expect(stockRow[1]).toBe('no inventory is tracked');
    expect(stockRow[5]).toContain('A high number is not automatically good');
  });
});

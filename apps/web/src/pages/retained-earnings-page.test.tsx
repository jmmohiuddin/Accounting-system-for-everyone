import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { StatementFigureDto, StatementOfRetainedEarningsDto } from '@nfos/shared';
import { ModeProvider } from '@/mode';
import { RetainedEarningsPage } from './retained-earnings-page.js';

const { getRetainedEarningsMock } = vi.hoisted(() => ({ getRetainedEarningsMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, reportsApi: { getRetainedEarnings: getRetainedEarningsMock } };
});

const { useThemeMock } = vi.hoisted(() => ({ useThemeMock: vi.fn() }));
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});

const { downloadCsvMock } = vi.hoisted(() => ({ downloadCsvMock: vi.fn() }));
vi.mock('@/lib/csv-export.js', () => ({ downloadCsv: downloadCsvMock }));

function figure(value: string): StatementFigureDto {
  const bracket = (v: string) => (v.startsWith('-') ? `(${v.slice(1)})` : v);
  return {
    value,
    display: bracket(value),
    comparativeValue: null,
    comparativeDisplay: null,
    variance: null,
    varianceDisplay: null,
  };
}

const DISTRIBUTIONS_NOTE =
  'Distributions to owners are not an expense. They are a share of profit being handed out.';

function report(
  overrides: Partial<StatementOfRetainedEarningsDto> = {},
): StatementOfRetainedEarningsDto {
  return {
    header: {
      statement: 'STATEMENT_OF_RETAINED_EARNINGS',
      title: 'Statement of Retained Earnings',
      basis: 'ACCRUAL',
      basisNote: 'Prepared on the accrual basis.',
      asOf: null,
      comparativeAsOf: null,
      periodStart: '2026-07-01T00:00:00.000Z',
      periodEnd: '2026-09-30T23:59:59.999Z',
      comparativePeriodStart: null,
      comparativePeriodEnd: null,
      generatedAt: '2026-10-01T10:00:00.000Z',
    },
    beginningRetainedEarnings: figure('186700.00'),
    netIncome: figure('195398.00'),
    distributions: figure('-40000.00'),
    otherMovements: figure('0.00'),
    endingRetainedEarnings: figure('342098.00'),
    formula: '186700.00 + 195398.00 − 40000.00 + 0.00 = 342098.00',
    rollForwardTiesOut: true,
    owners: [
      {
        founderId: 'f1',
        founderName: 'Rafiq',
        beginningBalance: figure('93350.00'),
        earningsAllocated: figure('97699.00'),
        distributions: figure('-20000.00'),
        otherMovements: figure('0.00'),
        endingBalance: figure('171049.00'),
      },
    ],
    bridge: {
      fromStatement: 'INCOME_STATEMENT',
      fromPeriodStart: '2026-07-01T00:00:00.000Z',
      fromPeriodEnd: '2026-09-30T23:59:59.999Z',
      netIncomeConsumed: { value: '195398.00', display: '195398.00' },
      toStatement: 'BALANCE_SHEET',
      toAsOf: '2026-09-30T23:59:59.999Z',
      retainedEarningsProduced: { value: '342098.00', display: '342098.00' },
      explanation:
        'This statement consumes net income from the Income Statement and produces the equity ' +
        'figure the Balance Sheet needs.',
    },
    notes: [DISTRIBUTIONS_NOTE, 'Retained earnings is not cash.'],
    ...overrides,
  };
}

function renderPage(mode: 'SIMPLE' | 'ACCOUNTING' = 'SIMPLE') {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/reports/retained-earnings']}>
        <ModeProvider initialMode={mode}>
          <RetainedEarningsPage />
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('RetainedEarningsPage', () => {
  it('names both ends of the bridge — the statement it consumes and the one it feeds (AC-165)', async () => {
    getRetainedEarningsMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Income Statement' })).toHaveAttribute(
        'href',
        '/reports/income-statement',
      ),
    );
    expect(screen.getByRole('link', { name: 'Balance Sheet' })).toHaveAttribute(
      'href',
      '/reports/balance-sheet?asOf=2026-09-30',
    );
    expect(screen.getByText(/consumes net income from the Income Statement/)).toBeInTheDocument();
  });

  it("renders the backend's roll-forward formula verbatim, and its verdict", async () => {
    getRetainedEarningsMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByText('186700.00 + 195398.00 − 40000.00 + 0.00 = 342098.00'),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText(/The roll-forward ties out/)).toBeInTheDocument();
  });

  it('AC-166: says that money taken out is not an expense', async () => {
    getRetainedEarningsMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText(DISTRIBUTIONS_NOTE)).toBeInTheDocument());
    expect(screen.getByText('Retained earnings is not cash.')).toBeInTheDocument();
  });

  it('N-03: money taken out is a negative figure in parentheses', async () => {
    getRetainedEarningsMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getAllByText('(৳ 40,000.00)').length).toBeGreaterThan(0));
  });

  it('T-04: the closing figure is the grand total, carrying the double rule', async () => {
    const { container } = renderPage();
    getRetainedEarningsMock.mockResolvedValue(report());

    await waitFor(() => expect(container.querySelector('tr.statement-row-total')).not.toBeNull());
    const totalCells = container.querySelectorAll('tr.statement-row-total > *');
    for (const cell of totalCells) {
      expect(cell.className).toContain('[border-bottom-style:double]');
    }
  });

  it('breaks the movement down per owner without recomputing anything', async () => {
    getRetainedEarningsMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText('Rafiq')).toBeInTheDocument());
    expect(screen.getByText('৳ 1,71,049.00')).toBeInTheDocument();
  });

  it('warns in words when the roll-forward does NOT tie out (C-03)', async () => {
    getRetainedEarningsMock.mockResolvedValue(report({ rollForwardTiesOut: false }));
    renderPage();

    await waitFor(() => expect(screen.getByText(/does NOT tie out/i)).toBeInTheDocument());
  });
});

describe('RetainedEarningsPage — export and guidance', () => {
  it('FR-157: exports the statement AND the per-owner breakdown, in one file', async () => {
    getRetainedEarningsMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage('ACCOUNTING');

    await waitFor(() =>
      expect(screen.getAllByText('Ending Retained Earnings').length).toBeGreaterThan(0),
    );
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    const [filename, headers, rows] = downloadCsvMock.mock.calls.at(-1) as [
      string,
      string[],
      string[][],
    ];

    expect(filename).toBe('retained-earnings-2026-07-01-to-2026-09-30.csv');
    // No comparative was requested, so there is no comparative or change
    // column: an empty one would read as "unchanged" rather than as "not
    // asked for" (N-07's reasoning, applied to the file).
    expect(headers.slice(0, 3)).toEqual(['Section', 'Line', 'Level']);
    expect(headers).toHaveLength(4);
    // The money column is headed with the period it covers, exactly as the
    // table heads it — a column called "Amount" in a file that has left the
    // app says nothing about which months it is.
    expect(headers[3]).toMatch(/^1 Jul 2026 – 30 Sept? 2026$/);

    // The statement's own closing figure, with no section above it…
    const ending = rows.find((row) => row[0] === '' && row[1] === 'Ending Retained Earnings');
    expect(ending?.[2]).toBe('Total');
    expect(ending?.[3]).toBe('342098.00');

    // …and the same line for one owner, carrying that owner's name, so the
    // two cannot be mistaken for each other once the file is out of the app.
    const ownerEnding = rows.find(
      (row) => row[0] === 'Rafiq' && row[1] === 'Ending Retained Earnings',
    );
    expect(ownerEnding?.[3]).toBe('171049.00');
  });

  it('FR-185: offers "how to read this", closed by default', async () => {
    getRetainedEarningsMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /How to read this/ })).toHaveAttribute(
        'aria-expanded',
        'false',
      ),
    );
  });
});

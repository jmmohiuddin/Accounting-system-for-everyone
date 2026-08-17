import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { TrialBalanceDto } from '@nfos/shared';
import { TrialBalanceReportPage } from './trial-balance-report-page.js';

const { getTrialBalanceMock } = vi.hoisted(() => ({ getTrialBalanceMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, reportsApi: { getTrialBalance: getTrialBalanceMock } };
});

const { downloadCsvMock } = vi.hoisted(() => ({ downloadCsvMock: vi.fn() }));
vi.mock('@/lib/csv-export.js', () => ({ downloadCsv: downloadCsvMock }));

const { useThemeMock } = vi.hoisted(() => ({ useThemeMock: vi.fn() }));
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});

function report(overrides: Partial<TrialBalanceDto> = {}): TrialBalanceDto {
  return {
    // The Trial Balance rebuild (FR-60…FR-63) added a header, the
    // unadjusted/adjusted scope, an explicit verdict, per-line abnormal
    // flags, and the "what a trial balance cannot catch" section. All of it
    // comes from the backend verbatim, so the fixture carries it rather
    // than the page inventing any of it.
    header: {
      statement: 'TRIAL_BALANCE',
      title: 'Adjusted Trial Balance',
      basis: 'ACCRUAL',
      basisNote: 'Accrual basis.',
      asOf: '2026-01-15T10:00:00.000Z',
      comparativeAsOf: null,
      periodStart: null,
      periodEnd: null,
      comparativePeriodStart: null,
      comparativePeriodEnd: null,
      generatedAt: '2026-01-15T10:00:00.000Z',
    },
    asOf: '2026-01-15T10:00:00.000Z',
    scope: 'ADJUSTED',
    lines: [
      {
        accountId: '018f4d3a-0000-7000-8000-000000000001',
        accountCode: '1100',
        accountName: 'Bank Account(s)',
        type: 'ASSET',
        debitBalance: '5000.00',
        creditBalance: '0.00',
        isAbnormal: false,
        abnormalExplanation: null,
      },
      {
        accountId: '018f4d3a-0000-7000-8000-000000000002',
        accountCode: '4400',
        accountName: 'Consulting Revenue',
        type: 'REVENUE',
        debitBalance: '0.00',
        creditBalance: '5000.00',
        isAbnormal: false,
        abnormalExplanation: null,
      },
    ],
    totalDebit: '5000.00',
    totalCredit: '5000.00',
    balanced: true,
    verdict: 'Balanced. Total debits of 5000.00 equal total credits of 5000.00.',
    limitations: {
      summary: 'A trial balance proves one thing only: that total debits equal total credits.',
      cannotCatch: [
        { mistake: 'An entry posted to the wrong account.', whyItStillBalances: 'Still equal.' },
        { mistake: 'A transaction left out entirely.', whyItStillBalances: 'Nothing recorded.' },
        { mistake: 'The same transaction recorded twice.', whyItStillBalances: 'Both balance.' },
      ],
      whatCatchesThem: 'The Verification Report.',
    },
    ...overrides,
  };
}

function renderPage() {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/reports/trial-balance']}>
        <TrialBalanceReportPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('TrialBalanceReportPage', () => {
  it('renders every line and the backend-computed totals', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText('Bank Account(s)')).toBeInTheDocument());
    expect(screen.getByText('Consulting Revenue')).toBeInTheDocument();
    expect(screen.getAllByText('৳ 5,000.00')).toHaveLength(4); // 2 lines + 2 totals
  });

  it('shows a Balanced badge when the report is balanced', async () => {
    getTrialBalanceMock.mockResolvedValue(report({ balanced: true }));
    renderPage();

    await waitFor(() => expect(screen.getByText('Balanced')).toBeInTheDocument());
  });

  it('shows a Not Balanced badge when the backend reports imbalance', async () => {
    getTrialBalanceMock.mockResolvedValue(report({ balanced: false }));
    renderPage();

    await waitFor(() => expect(screen.getByText('Not Balanced')).toBeInTheDocument());
  });

  it('shows a genuinely-empty message (not a filter message) when the backend returns zero lines', async () => {
    getTrialBalanceMock.mockResolvedValue(
      report({ lines: [], totalDebit: '0.00', totalCredit: '0.00' }),
    );
    renderPage();

    await waitFor(() => expect(screen.getByText('No account activity yet')).toBeInTheDocument());
    expect(screen.queryByText('No accounts match these filters')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Search')).not.toBeInTheDocument();
  });

  it('search narrows the visible rows without changing the totals row', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Bank Account(s)')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Search'), 'Consulting');

    expect(screen.queryByText('Bank Account(s)')).not.toBeInTheDocument();
    expect(screen.getByText('Consulting Revenue')).toBeInTheDocument();
    // Totals row still reflects the backend's full-report totals, not a
    // recomputed sum over the filtered subset.
    expect(screen.getByText('Total')).toBeInTheDocument();
    expect(screen.getAllByText('৳ 5,000.00').length).toBeGreaterThanOrEqual(1);
  });

  it('type filter narrows the visible rows', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Bank Account(s)')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Type'), 'Revenue');

    expect(screen.queryByText('Bank Account(s)')).not.toBeInTheDocument();
    expect(screen.getByText('Consulting Revenue')).toBeInTheDocument();
  });

  it('Export CSV passes the currently filtered rows, never recomputed figures', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Bank Account(s)')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    expect(downloadCsvMock).toHaveBeenCalledWith(
      expect.stringContaining('trial-balance'),
      ['Section', 'Code', 'Line', 'Level', 'Type', 'Debit', 'Credit'],
      expect.arrayContaining([['', '1100', 'Bank Account(s)', 'Line', 'Asset', '5000.00', '0.00']]),
    );
  });

  /**
   * FR-60 says a trial balance states its totals and whether it balances.
   * The export used to state neither: it walked the filtered lines and
   * emitted the account rows alone, so the file omitted both — and a
   * spreadsheet reader could only recover the totals by summing a column
   * that, on a filtered export, was not the whole report.
   */
  it('FR-60: the exported file carries the backend’s totals row and its balanced verdict', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Bank Account(s)')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    const rows = downloadCsvMock.mock.calls.at(-1)?.[2] as string[][];

    // The backend's totals, marked as a Total so nobody sums them with the
    // lines above.
    expect(rows).toContainEqual(['', '', 'Total', 'Total', '', '5000.00', '5000.00']);
    // The verdict, in the backend's own words, with empty money cells — a
    // sentence is not a figure and must not land in a summed column.
    expect(rows).toContainEqual([
      '',
      '',
      'Balanced. Total debits of 5000.00 equal total credits of 5000.00.',
      'Note',
      '',
      '',
      '',
    ]);
  });

  /**
   * Without this the two exports are byte-identical in structure and differ
   * only in how many rows they happen to have, so a filtered file reads as a
   * complete trial balance whose lines mysteriously do not reach its total.
   */
  it('says in the file when the list was filtered, and that the total is still the whole report’s', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Bank Account(s)')).toBeInTheDocument());

    // Unfiltered: no such note, because there is nothing to warn about.
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    const unfiltered = downloadCsvMock.mock.calls.at(-1)?.[2] as string[][];
    expect(unfiltered.some((row) => row[2]?.startsWith('Filtered —'))).toBe(false);

    await user.selectOptions(screen.getByLabelText('Type'), 'Revenue');
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    const filtered = downloadCsvMock.mock.calls.at(-1)?.[2] as string[][];

    expect(filtered.some((row) => row[2]?.startsWith('Filtered — 1 of 2 accounts'))).toBe(true);
    // And the total is still the backend's total for all of them, not a sum
    // of what survived the filter.
    expect(filtered).toContainEqual(['', '', 'Total', 'Total', '', '5000.00', '5000.00']);
    expect(filtered.some((row) => row[2] === 'Bank Account(s)')).toBe(false);
  });

  it('FR-63/AC-078: states what a trial balance CANNOT catch, in full', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    renderPage();

    // A required honesty feature, not a nicety — a balanced trial balance
    // is routinely read as "the books are correct". The backend supplies
    // the wording and it is shown, not summarised away.
    await waitFor(() =>
      expect(
        screen.getByText(
          'A trial balance proves one thing only: that total debits equal total credits.',
        ),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText('An entry posted to the wrong account.')).toBeInTheDocument();
    expect(screen.getByText('A transaction left out entirely.')).toBeInTheDocument();
    expect(screen.getByText('The same transaction recorded twice.')).toBeInTheDocument();
    expect(screen.getByText('Still equal.')).toBeInTheDocument();
    expect(screen.getByText('The Verification Report.')).toBeInTheDocument();
  });

  it('FR-60: states the balanced verdict in words, not only as two totals to compare by eye', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByText('Balanced. Total debits of 5000.00 equal total credits of 5000.00.'),
      ).toBeInTheDocument(),
    );
  });

  it('INV-18/P-03: basis and as-at in the header, generation timestamp in the footer', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(screen.getByText(/As at 15 January 2026 · Accrual basis/)).toBeInTheDocument(),
    );
    expect(screen.getByText('Generated 15 January 2026 at 10:00 UTC.')).toBeInTheDocument();
  });

  it('asks the backend for the chosen scope', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Bank Account(s)')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Scope'), 'UNADJUSTED');

    await waitFor(() => expect(getTrialBalanceMock).toHaveBeenCalledWith({ scope: 'UNADJUSTED' }));
  });

  it('FR-62: an abnormal balance is flagged with the WORD and its explanation, never a colour alone', async () => {
    const base = report();
    getTrialBalanceMock.mockResolvedValue(
      report({
        lines: [
          {
            ...base.lines[0]!,
            isAbnormal: true,
            abnormalExplanation: 'An asset with a credit balance usually means an overpayment.',
          },
        ],
      }),
    );
    renderPage();

    await waitFor(() => expect(screen.getByText('Abnormal')).toBeInTheDocument());
    expect(
      screen.getByText('An asset with a credit balance usually means an overpayment.'),
    ).toBeInTheDocument();
  });

  it('renders in Accounting vocabulary regardless of mode — the surface is Simple-mode-hidden, not paraphrased (§2.1)', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Adjusted Trial Balance' })).toBeInTheDocument(),
    );
    expect(screen.getByRole('columnheader', { name: 'Debit' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Credit' })).toBeInTheDocument();
    // Account codes are visible here, and only here.
    expect(screen.getByText('1100')).toBeInTheDocument();
  });

  it('Print calls window.print()', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Bank Account(s)')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Print' }));

    expect(printSpy).toHaveBeenCalledOnce();
    printSpy.mockRestore();
  });

  /**
   * The exported file is the one surface the V-01 guard structurally cannot
   * see: `findTier1Violations()` walks a rendered DOM and a downloaded CSV
   * is not in it — while §13.3 names exports explicitly ("including … PDF
   * exports"). This screen's answer is not to paraphrase (a trial balance
   * whose columns were renamed would not be a trial balance; §2.1 hides the
   * surface from Simple mode instead), so the guarantee that matters is
   * that the file and the screen say the SAME thing. One constant feeds
   * both, and this test is what stops them drifting.
   */
  it('the CSV header row carries the same wording as the column headers on screen', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Bank Account(s)')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    const header = downloadCsvMock.mock.calls.at(-1)?.[1] as string[];
    const onScreen = screen.getAllByRole('columnheader').map((th) => th.textContent?.trim());

    // The two money columns, whatever they are called.
    for (const column of header.slice(-2)) {
      expect(onScreen).toContain(column);
    }
  });
});

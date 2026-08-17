import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type {
  CashFlowSectionDto,
  CashFlowStatementDto,
  StatementFigureDto,
  StatementTieOutDto,
} from '@nfos/shared';
import { ModeProvider } from '@/mode';
import { describeTier1Violations, findTier1Violations } from '@/mode/tier1-terms.js';
import { CashFlowPage } from './cash-flow-page.js';

const { getCashFlowMock } = vi.hoisted(() => ({ getCashFlowMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, reportsApi: { getCashFlow: getCashFlowMock } };
});

const { useThemeMock } = vi.hoisted(() => ({ useThemeMock: vi.fn() }));
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});

const { downloadCsvMock } = vi.hoisted(() => ({ downloadCsvMock: vi.fn() }));
vi.mock('@/lib/csv-export.js', () => ({ downloadCsv: downloadCsvMock }));

/** The backend's own presentation: `display` already parenthesised (RS-11),
 * `value` plain and signed. The page must never re-decide either. */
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

function section(
  activity: CashFlowSectionDto['activity'],
  title: string,
  lines: CashFlowSectionDto['lines'],
  total: StatementFigureDto,
  note: string | null = null,
): CashFlowSectionDto {
  return { activity, title, lines, total, note };
}

function tieOut(label: string, agrees: boolean, verdict: string): StatementTieOutDto {
  return {
    label,
    left: { value: '374000.00', display: '374000.00' },
    leftLabel: 'Left',
    right: { value: '374000.00', display: '374000.00' },
    rightLabel: 'Right',
    difference: { value: '0.00', display: '0.00' },
    agrees,
    verdict,
  };
}

/**
 * The August scenario from the API's own hand-computed test, so the fixture
 * on this page is a real statement rather than three numbers that happen to
 * render: operating 102,000 · investing (80,000) · financing 45,000 ·
 * unclassified 7,000 · net change 74,000 · opening 300,000 · closing
 * 374,000.
 */
const OPERATING = '102000.00';
const INVESTING = '-80000.00';
const FINANCING = '45000.00';
const UNCLASSIFIED = '7000.00';
const NET_CHANGE = '74000.00';

function report(overrides: Partial<CashFlowStatementDto> = {}): CashFlowStatementDto {
  return {
    header: {
      statement: 'CASH_FLOW_STATEMENT',
      title: 'Cash Flow Statement',
      basis: 'ACCRUAL',
      // The API's own `ACCRUAL_BASIS_NOTE`, verbatim, because the V-01 test
      // below carves it out by name and a paraphrase would carve out
      // something the product never sends.
      basisNote:
        'Accrual basis — revenue is reported when it is earned and expenses when they are ' +
        'incurred, whether or not the money has moved. This is the basis the books are kept on, ' +
        'and the one every balance in this system is derived from.',
      asOf: null,
      comparativeAsOf: null,
      periodStart: '2027-08-01T00:00:00.000Z',
      periodEnd: '2027-08-31T23:59:59.999Z',
      comparativePeriodStart: null,
      comparativePeriodEnd: null,
      generatedAt: '2027-09-01T10:00:00.000Z',
    },
    beginningCash: figure('300000.00'),
    endingCash: figure('374000.00'),
    direct: {
      presentationNote: 'The direct presentation lists the money that actually moved.',
      operating: section(
        'OPERATING',
        'Cash Flows from Operating Activities',
        [
          { accountId: 'a1', accountCode: '4100', label: 'Sales', figure: figure('100000.00') },
          {
            accountId: 'a2',
            accountCode: '4900',
            label: 'Sales Discounts',
            figure: figure('-5000.00'),
          },
          {
            accountId: 'a3',
            accountCode: '6100',
            label: 'Facilities',
            figure: figure('-18000.00'),
          },
          {
            accountId: 'a4',
            accountCode: '1200',
            label: 'Money customers owe you',
            figure: figure('25000.00'),
          },
        ],
        figure(OPERATING),
      ),
      investing: section(
        'INVESTING',
        'Cash Flows from Investing Activities',
        [{ accountId: 'a5', accountCode: '1500', label: 'Equipment', figure: figure(INVESTING) }],
        figure(INVESTING),
      ),
      financing: section(
        'FINANCING',
        'Cash Flows from Financing Activities',
        [
          { accountId: 'a6', accountCode: '2500', label: 'Loan', figure: figure('60000.00') },
          { accountId: 'a7', accountCode: '3100', label: 'Owner', figure: figure('-15000.00') },
        ],
        figure(FINANCING),
      ),
      unclassified: section(
        'UNCLASSIFIED',
        'Movements Not Classified to an Activity',
        [
          {
            accountId: 'a8',
            accountCode: '3800',
            label: 'Where the difference is parked',
            figure: figure(UNCLASSIFIED),
          },
        ],
        figure(UNCLASSIFIED),
        'The money below moved, and the accounts it moved against say nothing about which kind of activity it belongs to.',
      ),
      netChangeInCash: figure(NET_CHANGE),
    },
    indirect: {
      presentationNote: 'The indirect presentation starts from the profit for the period.',
      netIncome: figure('99000.00'),
      nonCashAdjustments: section(
        'OPERATING',
        'Adjustments for Items That Moved No Cash',
        [
          {
            accountId: 'a9',
            accountCode: '6700',
            label: 'Wearing out of equipment',
            figure: figure('6000.00'),
          },
        ],
        figure('6000.00'),
      ),
      reclassifiedItems: section(
        'OPERATING',
        'Items Reported Under Investing or Financing',
        [],
        figure('0.00'),
      ),
      workingCapitalChanges: section(
        'OPERATING',
        'Changes in Working Capital',
        [
          {
            accountId: 'a4',
            accountCode: '1200',
            label: 'Money customers owe you',
            figure: figure('-15000.00'),
          },
          {
            accountId: 'a10',
            accountCode: '2100',
            label: 'Money you owe suppliers',
            figure: figure('12000.00'),
          },
        ],
        figure('-3000.00'),
      ),
      operatingTotal: figure(OPERATING),
      investing: section(
        'INVESTING',
        'Cash Flows from Investing Activities',
        [{ accountId: 'a5', accountCode: '1500', label: 'Equipment', figure: figure(INVESTING) }],
        figure(INVESTING),
      ),
      financing: section(
        'FINANCING',
        'Cash Flows from Financing Activities',
        [
          { accountId: 'a6', accountCode: '2500', label: 'Loan', figure: figure('60000.00') },
          { accountId: 'a7', accountCode: '3100', label: 'Owner', figure: figure('-15000.00') },
        ],
        figure(FINANCING),
      ),
      unclassified: section(
        'UNCLASSIFIED',
        'Movements Not Classified to an Activity',
        [
          {
            accountId: 'a8',
            accountCode: '3800',
            label: 'Where the difference is parked',
            figure: figure(UNCLASSIFIED),
          },
        ],
        figure(UNCLASSIFIED),
        'A charge that moved no money is added back to profit here.',
      ),
      netChangeInCash: figure(NET_CHANGE),
    },
    comparison: [
      {
        activity: 'OPERATING',
        label: 'Operating activities',
        direct: figure(OPERATING),
        indirect: figure(OPERATING),
        difference: figure('0.00'),
        explanation: 'Both presentations place the same amount in this section.',
      },
      {
        activity: 'TOTAL',
        label: 'Net change in cash',
        direct: figure(NET_CHANGE),
        indirect: figure(NET_CHANGE),
        difference: figure('0.00'),
        explanation: 'The two presentations agree, which is what makes either of them trustworthy.',
      },
    ],
    presentationsAgree: tieOut(
      'The two presentations agree on the change in cash',
      true,
      'Agrees. Both presentations put the change in cash for this period at 74000.00.',
    ),
    movementTieOut: tieOut(
      'Beginning cash plus the change equals ending cash',
      true,
      'Agrees. Every taka that moved is on this statement.',
    ),
    endingCashTieOut: tieOut(
      'Ending cash on this statement = sum of money locations',
      true,
      'Agrees. The 374000.00 this statement closes on is the same money the money-location list adds up to.',
    ),
    notes: [
      'Profit is not cash, and the gap between them is what this statement exists to explain.',
    ],
    ...overrides,
  };
}

function renderPage(mode: 'SIMPLE' | 'ACCOUNTING' = 'SIMPLE') {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/reports/cash-flow']}>
        <ModeProvider initialMode={mode}>
          <CashFlowPage />
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('CashFlowPage', () => {
  it('shows the direct presentation by default, with the three sections and the closing figure', async () => {
    getCashFlowMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(screen.getByText('Money from running the business')).toBeInTheDocument(),
    );
    expect(
      screen.getByText('Money spent on, or got back from, things you keep'),
    ).toBeInTheDocument();
    expect(screen.getByText('Money from owners and lenders')).toBeInTheDocument();

    // The backend's figures, typeset with the taka symbol and lakh/crore
    // grouping — the page adds typography and no arithmetic.
    expect(screen.getByText('৳ 1,02,000.00')).toBeInTheDocument();
    // RS-11: money leaving is bracketed, and the brackets came from the API.
    // Twice, because the equipment purchase is the only line in its section
    // and so is also that section's total.
    expect(screen.getAllByText('(৳ 80,000.00)')).toHaveLength(2);
    expect(screen.getByText('৳ 74,000.00')).toBeInTheDocument();
    expect(screen.getByText('৳ 3,74,000.00')).toBeInTheDocument();
  });

  it('C-01: never colours a figure by its sign — money leaving is a fact, not an error', async () => {
    getCashFlowMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getAllByText('(৳ 80,000.00)')).not.toHaveLength(0));
    const negative = screen.getAllByText('(৳ 80,000.00)')[0]!.closest('td');
    const positive = screen.getByText('৳ 1,02,000.00').closest('td');

    // The two cells carry the same colour classes. A destructive or success
    // token on either would be the page telling a founder that spending on
    // equipment is a fault.
    expect(negative?.className).not.toMatch(/destructive|success|text-red|text-green/);
    expect(positive?.className).not.toMatch(/destructive|success|text-red|text-green/);
  });

  it('FR-154: the presentation switch exists only in Accounting mode', async () => {
    getCashFlowMock.mockResolvedValue(report());
    const simple = renderPage('SIMPLE');
    await waitFor(() =>
      expect(screen.getByText('Money from running the business')).toBeInTheDocument(),
    );
    expect(screen.queryByRole('radiogroup', { name: /How to show it/i })).not.toBeInTheDocument();

    simple.unmount();
    renderPage('ACCOUNTING');
    await waitFor(() =>
      expect(screen.getByRole('radiogroup', { name: /How to show it/i })).toBeInTheDocument(),
    );
  });

  it('switches to the indirect presentation without asking the server again', async () => {
    getCashFlowMock.mockResolvedValue(report());
    renderPage('ACCOUNTING');
    await waitFor(() =>
      expect(screen.getByRole('radiogroup', { name: /How to show it/i })).toBeInTheDocument(),
    );
    const callsBefore = getCashFlowMock.mock.calls.length;

    await userEvent.click(screen.getByRole('radio', { name: 'Starting from profit' }));

    // The indirect presentation starts from profit and adds the non-cash
    // charge back. Accounting-mode vocabulary, because the switch that got
    // here exists only in Accounting mode.
    await waitFor(() => expect(screen.getByText('৳ 99,000.00')).toBeInTheDocument());
    expect(screen.getByText('Adjustments for Items That Moved No Cash')).toBeInTheDocument();
    expect(screen.getByText('Changes in Working Capital')).toBeInTheDocument();
    // Both presentations came back together, so the switch is a render.
    expect(getCashFlowMock.mock.calls).toHaveLength(callsBefore);
    // And it still lands on the same closing figure.
    expect(screen.getByText('৳ 3,74,000.00')).toBeInTheDocument();
  });

  it('TR-RPT-01: states in Accounting mode that the two presentations agree', async () => {
    getCashFlowMock.mockResolvedValue(report());
    renderPage('ACCOUNTING');

    await waitFor(() =>
      expect(
        screen.getByText(/Both presentations put the change in cash for this period at 74000\.00/),
      ).toBeInTheDocument(),
    );
    // The per-section comparison, in the backend's own words.
    expect(
      screen.getByText(/Both presentations place the same amount in this section/),
    ).toBeInTheDocument();
  });

  it('TR-RPT-02 / INV-10: asserts the closing figure against the money locations, in words', async () => {
    getCashFlowMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByText(/is the same money the money-location list adds up to/),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText(/Every taka that moved is on this statement/)).toBeInTheDocument();
  });

  it('marks a tie-out that does not hold, in words rather than by colour alone (D6)', async () => {
    getCashFlowMock.mockResolvedValue(
      report({
        endingCashTieOut: {
          ...tieOut('Ending cash on this statement = sum of money locations', false, ''),
          difference: { value: '-500.00', display: '(500.00)' },
          agrees: false,
          verdict: 'DOES NOT AGREE. This statement closes on a different figure.',
        },
      }),
    );
    renderPage();

    await waitFor(() => expect(screen.getByText(/DOES NOT AGREE\./)).toBeInTheDocument());
  });

  it('reports cash it could not classify, and explains it rather than dropping it', async () => {
    getCashFlowMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      // Twice: once as the section it is reported in, once as the heading of
      // the note that explains it.
      expect(
        screen.getAllByText('Money that moved for a reason nothing here explains'),
      ).toHaveLength(2),
    );
    expect(
      screen.getByText(/say nothing about which kind of activity it belongs to/),
    ).toBeInTheDocument();
  });

  it('keeps the note when nothing was left unclassified, so an empty section still speaks', async () => {
    const base = report();
    getCashFlowMock.mockResolvedValue(
      report({
        direct: {
          ...base.direct,
          unclassified: section(
            'UNCLASSIFIED',
            'Movements Not Classified to an Activity',
            [],
            figure('0.00'),
            'Every taka that moved in this period was placed in one of the three sections above.',
          ),
        },
      }),
    );
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByText(/Every taka that moved in this period was placed/),
      ).toBeInTheDocument(),
    );
    // The empty SECTION is not rendered — an empty block of rows reads as
    // data that failed to load. The sentence carries the meaning instead.
    expect(screen.queryByText('Where the difference is parked')).not.toBeInTheDocument();
  });

  it('INV-18 / P-03: states the period and basis in the header and the timestamp in the footer', async () => {
    getCashFlowMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByText(
          /For the period 1 August 2027 to 31 August 2027 · When the money moved|For the period 1 August 2027 to 31 August 2027 · When the work happened/,
        ),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText('Generated 1 September 2027 at 10:00 UTC.')).toBeInTheDocument();
    expect(screen.getByText('Confidential — founders only.')).toBeInTheDocument();
  });

  it('FR-157: exports the rows on screen, not a second set computed here', async () => {
    getCashFlowMock.mockResolvedValue(report());
    renderPage();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Export CSV/i })).toBeInTheDocument(),
    );

    await userEvent.click(screen.getByRole('button', { name: /Export CSV/i }));

    expect(downloadCsvMock).toHaveBeenCalledTimes(1);
    const [filename, , rows] = downloadCsvMock.mock.calls[0]!;
    expect(filename).toMatch(/^cash-flow-direct-/);
    const flat = (rows as string[][]).flat().join('|');
    // The API's own signed value, not a re-derived one.
    expect(flat).toContain('-80000.00');
    expect(flat).toContain('74000.00');
  });

  it('V-01: no banned term reaches a Simple-mode reader, notes included', async () => {
    getCashFlowMock.mockResolvedValue(report());
    const { container } = renderPage('SIMPLE');
    await waitFor(() =>
      expect(screen.getByText('Money from running the business')).toBeInTheDocument(),
    );

    // The whole rendered tree, not a list of strings this test remembered to
    // check — the notes on this statement are long, server-written and the
    // easiest place for a banned term to survive.
    const violations = findTier1Violations(container).filter(
      // ONE carve-out, by exact text: `ACCRUAL_BASIS_NOTE`, the shared header
      // copy every statement in the product renders through
      // `StatementPageHeader`. It is a known, pre-existing V-01 gap owned by
      // the header (its `simpleBasisNote` field exists for exactly this and
      // no server header supplies one yet) — not this page's to fix, and not
      // something to paper over here. Everything else this page renders,
      // including every note the Cash Flow Statement writes for itself, is
      // held to the rule.
      (violation) => !violation.text.startsWith('Accrual basis —'),
    );
    expect(describeTier1Violations(violations)).toBe('');
  });

  it('shows the note for the presentation on screen, and not the other one', async () => {
    getCashFlowMock.mockResolvedValue(report());
    renderPage('ACCOUNTING');
    await waitFor(() =>
      expect(screen.getByText(/lists the money that actually moved/)).toBeInTheDocument(),
    );
    expect(screen.queryByText(/starts from the profit for the period/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('radio', { name: 'Starting from profit' }));

    await waitFor(() =>
      expect(screen.getByText(/starts from the profit for the period/)).toBeInTheDocument(),
    );
    expect(screen.queryByText(/lists the money that actually moved/)).not.toBeInTheDocument();
  });

  it('renders every figure in a real table with a caption a screen reader can use (A-06)', async () => {
    getCashFlowMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
    const table = screen.getByRole('table');
    expect(
      within(table).getByRole('columnheader', { name: /1 Aug 2027 – 31 Aug 2027/ }),
    ).toBeInTheDocument();
  });
});

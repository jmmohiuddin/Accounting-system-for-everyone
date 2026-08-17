import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetScheduleReportDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { AssetScheduleReportPage } from './asset-schedule-report-page.js';

const { getAssetScheduleReportMock, postDuePeriodsMock } = vi.hoisted(() => ({
  getAssetScheduleReportMock: vi.fn(),
  postDuePeriodsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    assetRegisterApi: {
      getAssetScheduleReport: getAssetScheduleReportMock,
      postDuePeriods: postDuePeriodsMock,
    },
  };
});

/**
 * FR-116 (fixed assets) and FR-123 (intangibles) — "the supporting schedule
 * an accountant expects", which is one page with a filter rather than two
 * pages that would drift apart.
 *
 * ── The books this suite reports on, and the answers by hand ───────────
 *
 * Two categories, so the per-category subtotal is a real subtotal rather
 * than a copy of the grand total — a single-category fixture would let a
 * page that renders `totals` in the subtotal row pass.
 *
 *   VEHICLES
 *     FA-0001 Delivery van   cost 60,000  added 60,000  disposed 0
 *                            this period 1,000  to date 1,000  NBV 59,000
 *     FA-0002 Forklift       cost 40,000  added      0  disposed 0
 *                            this period   500  to date 4,500  NBV 35,500
 *     subtotal               cost 100,000 added 60,000  disposed 0
 *                            this period 1,500  to date 5,500  NBV 94,500
 *
 *   OFFICE EQUIPMENT
 *     FA-0003 Laptop         cost 10,000  added      0  disposed 0
 *                            this period   200  to date 6,000  NBV 4,000
 *     subtotal               cost 10,000  added      0  disposed 0
 *                            this period   200  to date 6,000  NBV 4,000
 *
 *   TOTAL                    cost 110,000 added 60,000  disposed 0
 *                            this period 1,700  to date 11,500 NBV 98,500
 *
 * Checks: 100,000 + 10,000 = 110,000 cost. 1,500 + 200 = 1,700 for the
 * period. 5,500 + 6,000 = 11,500 to date. 94,500 + 4,000 = 98,500 net book
 * value. And 110,000 − 11,500 = 98,500, which is the identity the report is
 * for — every figure below is written as a literal from this block, never
 * computed in the test.
 *
 * On screen these carry Bangladeshi lakh grouping (N-04), so 100,000 reads
 * as `1,00,000` and 110,000 as `1,10,000`. The figures are the same; only
 * the separators move.
 *
 * The three assets carry three different `method` values on purpose. The
 * page does not currently render the method, so nothing here asserts it —
 * the payload exercises the shape without the test claiming coverage it
 * does not have.
 */
function figures(over: Partial<Record<string, string>> = {}) {
  return {
    cost: '0.00',
    additions: '0.00',
    disposals: '0.00',
    depreciationForPeriod: '0.00',
    accumulatedDepreciation: '0.00',
    netBookValue: '0.00',
    ...over,
  };
}

function report(overrides: Partial<AssetScheduleReportDto> = {}): AssetScheduleReportDto {
  return {
    asOf: '2026-05-31',
    assetClass: 'TANGIBLE',
    title: 'Fixed Asset Schedule',
    categories: [
      {
        categoryId: 'cat-vehicles',
        categoryName: 'Vehicles',
        ...figures({
          cost: '100000.00',
          additions: '60000.00',
          depreciationForPeriod: '1500.00',
          accumulatedDepreciation: '5500.00',
          netBookValue: '94500.00',
        }),
        assets: [
          {
            assetId: 'asset-1',
            assetNumber: 'FA-0001',
            name: 'Delivery van',
            method: 'STRAIGHT_LINE',
            ...figures({
              cost: '60000.00',
              additions: '60000.00',
              depreciationForPeriod: '1000.00',
              accumulatedDepreciation: '1000.00',
              netBookValue: '59000.00',
            }),
          },
          {
            assetId: 'asset-2',
            assetNumber: 'FA-0002',
            name: 'Forklift',
            method: 'DOUBLE_DECLINING',
            ...figures({
              cost: '40000.00',
              depreciationForPeriod: '500.00',
              accumulatedDepreciation: '4500.00',
              netBookValue: '35500.00',
            }),
          },
        ],
      },
      {
        categoryId: 'cat-office',
        categoryName: 'Office Equipment',
        ...figures({
          cost: '10000.00',
          depreciationForPeriod: '200.00',
          accumulatedDepreciation: '6000.00',
          netBookValue: '4000.00',
        }),
        assets: [
          {
            assetId: 'asset-3',
            assetNumber: 'FA-0003',
            name: 'Laptop',
            method: 'UNITS_OF_PRODUCTION',
            ...figures({
              cost: '10000.00',
              depreciationForPeriod: '200.00',
              accumulatedDepreciation: '6000.00',
              netBookValue: '4000.00',
            }),
          },
        ],
      },
    ],
    totals: figures({
      cost: '110000.00',
      additions: '60000.00',
      depreciationForPeriod: '1700.00',
      accumulatedDepreciation: '11500.00',
      netBookValue: '98500.00',
    }),
    ...overrides,
  } as AssetScheduleReportDto;
}

/** This page has no mode gate — it renders the same tree in both modes, so
 * SIMPLE is a real reader here rather than a refusal panel. */
function renderPage(mode: 'SIMPLE' | 'ACCOUNTING' = 'ACCOUNTING') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ModeProvider initialMode={mode}>
        <NotificationProvider>
          <MemoryRouter initialEntries={['/reports/asset-schedule']}>
            <AssetScheduleReportPage />
          </MemoryRouter>
        </NotificationProvider>
      </ModeProvider>
    </QueryClientProvider>,
  );
}

/** The row whose first cell is exactly `label` — the subtotal and total
 * rows are found by their name, never by index, so inserting a category
 * cannot silently repoint an assertion at a different row. */
function rowFor(label: string | RegExp): HTMLElement {
  const cell = screen.getByText(label);
  return cell.closest('tr') as HTMLElement;
}

describe('AssetScheduleReportPage', () => {
  beforeEach(() => vi.clearAllMocks());

  it('groups by category, with each asset under its own subtotal (FR-116)', async () => {
    getAssetScheduleReportMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());

    // The category subtotal is the sum of ITS assets, not the grand total.
    // Lakh grouping (N-04), not Western: 100,000 renders as 1,00,000.
    const vehicles = within(rowFor('Vehicles'));
    expect(vehicles.getByText('৳ 1,00,000.00')).toBeInTheDocument();
    expect(vehicles.getByText('৳ 94,500.00')).toBeInTheDocument();

    const office = within(rowFor('Office Equipment'));
    expect(office.getByText('৳ 10,000.00')).toBeInTheDocument();
    expect(office.getByText('৳ 4,000.00')).toBeInTheDocument();

    // And each asset appears under its category, by number and name.
    expect(screen.getByText('FA-0001')).toBeInTheDocument();
    expect(screen.getByText('FA-0002')).toBeInTheDocument();
    expect(screen.getByText('FA-0003')).toBeInTheDocument();
  });

  it('totals every column across categories, hand-computed', async () => {
    getAssetScheduleReportMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
    const total = within(rowFor('Total'));

    expect(total.getByText('৳ 1,10,000.00')).toBeInTheDocument(); // cost
    expect(total.getByText('৳ 60,000.00')).toBeInTheDocument(); // added
    expect(total.getByText('৳ 1,700.00')).toBeInTheDocument(); // this period
    expect(total.getByText('৳ 11,500.00')).toBeInTheDocument(); // to date
    // The identity the whole report exists to present: 110,000 − 11,500.
    expect(total.getByText('৳ 98,500.00')).toBeInTheDocument();
  });

  /**
   * V-01, and this is the one that matters on this screen.
   *
   * Unlike the depreciation schedule, this page has NO mode gate — a
   * Simple-mode founder sees this exact table, every column header, every
   * category name and every figure. It is table-heavy and accountant-shaped
   * by nature ("the supporting schedule an accountant expects"), which is
   * precisely the combination where a Tier 1 word survives review.
   *
   * Asserted against the fully populated payload, so the headers and the
   * body rows are all in the tree — an empty-state walk would check the
   * "nothing to show" sentence and prove nothing about the table.
   */
  it('V-01: no banned term reaches a Simple-mode reader, headers and rows included', async () => {
    getAssetScheduleReportMock.mockResolvedValue(report());
    const { container } = renderPage('SIMPLE');

    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
    expect(describeTier1Violations(findTier1Violations(container))).toBe('');
  });

  it('says "Depreciated" for fixed assets and "Amortized" for intangibles (FR-123)', async () => {
    getAssetScheduleReportMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
    expect(screen.getByText('Depreciated this period')).toBeInTheDocument();
    expect(screen.queryByText('Amortized this period')).not.toBeInTheDocument();

    getAssetScheduleReportMock.mockResolvedValue(
      report({ assetClass: 'INTANGIBLE', title: 'Intangible Assets Schedule' }),
    );
    await user.selectOptions(screen.getByLabelText('Kind'), 'INTANGIBLE');

    // The word follows the KIND being shown, so an intangibles schedule
    // never describes amortization as depreciation.
    await waitFor(() => expect(screen.getByText('Amortized this period')).toBeInTheDocument());
    expect(screen.queryByText('Depreciated this period')).not.toBeInTheDocument();
  });

  it('takes its heading from the server, so the page cannot name itself something else', async () => {
    getAssetScheduleReportMock.mockResolvedValue(
      report({ assetClass: 'INTANGIBLE', title: 'Intangible Assets Schedule' }),
    );
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Intangible Assets Schedule' }),
      ).toBeInTheDocument(),
    );
  });

  it('says nothing was held rather than showing an empty table', async () => {
    getAssetScheduleReportMock.mockResolvedValue(
      report({ categories: [], totals: figures() as AssetScheduleReportDto['totals'] }),
    );
    renderPage();

    await waitFor(() => expect(screen.getByText(/no fixed assets were/)).toBeInTheDocument());
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  /**
   * The page's own header comment is explicit that these columns come from
   * the LEDGER, not from the schedule: a plan with twelve months mapped and
   * nothing posted reports zero here, because the plan is not the ledger.
   * That is why the page offers to post what is outstanding instead of
   * quietly showing what the plan predicts — an accountant reading this
   * needs it to agree with the trial balance, and the only way to make it
   * agree is to actually post.
   */
  it('offers to record outstanding months, and re-reads the report afterwards', async () => {
    getAssetScheduleReportMock.mockResolvedValue(report());
    postDuePeriodsMock.mockResolvedValue({ posted: [{ scheduleId: 'row-1' }], skipped: [] });
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
    getAssetScheduleReportMock.mockClear();

    await user.click(screen.getByRole('button', { name: 'Record outstanding months' }));

    await waitFor(() => expect(postDuePeriodsMock).toHaveBeenCalledTimes(1));
    // Refetched, because the figures it just changed are the figures on
    // screen — leaving them stale would show a report that disagrees with
    // the ledger it was just made to match.
    await waitFor(() => expect(getAssetScheduleReportMock).toHaveBeenCalled());
  });
});

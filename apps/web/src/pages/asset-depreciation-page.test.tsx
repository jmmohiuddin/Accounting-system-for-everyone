import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetDto, AssetScheduleDto, DepreciationScheduleRowDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { AssetDepreciationPage } from './asset-depreciation-page.js';

const {
  getAssetMock,
  getDepreciationScheduleMock,
  postOnePeriodMock,
  postDuePeriodsMock,
  reviseDepreciationTermsMock,
} = vi.hoisted(() => ({
  getAssetMock: vi.fn(),
  getDepreciationScheduleMock: vi.fn(),
  postOnePeriodMock: vi.fn(),
  postDuePeriodsMock: vi.fn(),
  reviseDepreciationTermsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    assetRegisterApi: {
      getAsset: getAssetMock,
      getDepreciationSchedule: getDepreciationScheduleMock,
      postOnePeriod: postOnePeriodMock,
      postDuePeriods: postDuePeriodsMock,
      reviseDepreciationTerms: reviseDepreciationTermsMock,
    },
  };
});

function asset(overrides: Partial<AssetDto> = {}): AssetDto {
  return {
    id: 'asset-1',
    assetNumber: 'FA-0001',
    name: 'Delivery Van',
    description: null,
    assetClass: 'TANGIBLE',
    categoryId: 'cat-vehicle',
    categoryName: 'VEHICLE',
    status: 'ACTIVE',
    inUse: true,
    purchaseDate: '2026-01-01T00:00:00.000Z',
    inServiceDate: '2026-01-01T00:00:00.000Z',
    cost: '60000.00',
    salvageValue: '0.00',
    usefulLifeMonths: 60,
    legalLifeMonths: null,
    depreciationMethod: 'STRAIGHT_LINE',
    totalExpectedUnits: null,
    assetAccountId: 'acc-1500',
    accumulatedAccountId: 'acc-1550',
    expenseAccountId: 'acc-6700',
    notes: null,
    acquisitionJournalEntryId: 'entry-1',
    createdByFounderId: 'founder-1',
    disposalJournalEntryId: null,
    disposalProceeds: null,
    disposalDate: null,
    disposedAt: null,
    disposedByFounderId: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function row(
  periodNumber: number,
  overrides: Partial<DepreciationScheduleRowDto> = {},
): DepreciationScheduleRowDto {
  const opening = 60000 - (periodNumber - 1) * 1000;
  return {
    id: `row-${periodNumber}`,
    periodNumber,
    periodStart: `2026-${String(periodNumber).padStart(2, '0')}-01T00:00:00.000Z`,
    periodEnd: `2026-${String(periodNumber).padStart(2, '0')}-28T00:00:00.000Z`,
    openingBookValue: `${opening}.00`,
    depreciationAmount: '1000.00',
    accumulatedDepreciation: `${periodNumber * 1000}.00`,
    closingBookValue: `${opening - 1000}.00`,
    unitsThisPeriod: null,
    governingLife: 'USEFUL',
    status: 'SCHEDULED',
    journalEntryId: null,
    postedAt: null,
    ...overrides,
  };
}

function schedule(overrides: Partial<AssetScheduleDto> = {}): AssetScheduleDto {
  return {
    asset: asset(),
    schedule: [
      row(1, { status: 'POSTED', journalEntryId: 'je-1', postedAt: '2026-02-01T00:00:00.000Z' }),
      row(2),
      row(3),
    ],
    term: {
      months: 60,
      governedBy: 'USEFUL',
      usefulLifeMonths: 60,
      legalLifeMonths: null,
      explanation: 'Depreciated over 60 months (5 years), its expected useful life.',
    },
    ...overrides,
  };
}

/** ACCOUNTING mode by default. The page refuses in Simple mode — see its
 * own comment for why (`ScheduleTable`'s "Posted"/"Scheduled" are Tier 1)
 * — and the last test here pins that refusal rather than leaving it as an
 * untested branch. */
function renderPage(mode: 'SIMPLE' | 'ACCOUNTING' = 'ACCOUNTING') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ModeProvider initialMode={mode}>
        <NotificationProvider>
          <MemoryRouter initialEntries={['/assets/asset-1/depreciation']}>
            <Routes>
              <Route path="/assets/:id/depreciation" element={<AssetDepreciationPage />} />
            </Routes>
          </MemoryRouter>
        </NotificationProvider>
      </ModeProvider>
    </QueryClientProvider>,
  );
}

/**
 * FR-113 — "viewable IN FULL before it posts" — and FR-114's
 * review-before-post.
 *
 * The single most important property on this page is that a POSTED row and
 * a SCHEDULED row are never confusable: a founder who reads next March's
 * depreciation as already booked closes the month on the wrong number.
 * `ScheduleTable` carries that distinction in words, and this suite asserts
 * the words rather than any styling, for the same reason that component
 * does — a tint means nothing on a black-and-white printout.
 */
describe('AssetDepreciationPage', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows every period, with each row saying whether it has posted', async () => {
    getAssetMock.mockResolvedValue(asset());
    getDepreciationScheduleMock.mockResolvedValue(schedule());
    renderPage();

    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
    const table = within(screen.getByRole('table'));

    // One posted, two still to come — stated in words on each row.
    expect(table.getAllByText('Posted')).toHaveLength(1);
    expect(table.getAllByText('Scheduled')).toHaveLength(2);
    expect(screen.getByText('1 of 3 periods posted')).toBeInTheDocument();
  });

  it('states which life governs, in a sentence from the server (FR-121)', async () => {
    getAssetMock.mockResolvedValue(asset());
    getDepreciationScheduleMock.mockResolvedValue(schedule());
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByText('Depreciated over 60 months (5 years), its expected useful life.'),
      ).toBeInTheDocument(),
    );
  });

  it('reports what has ACTUALLY been written off, not what the plan predicts', async () => {
    // Period 1 has posted, so 1,000.00 — never period 3's planned 3,000.00.
    getAssetMock.mockResolvedValue(asset());
    getDepreciationScheduleMock.mockResolvedValue(schedule());
    renderPage();

    await waitFor(() => expect(screen.getByText('Written off so far')).toBeInTheDocument());
    // Scoped to the stat card: every row of the table also shows 1,000.00,
    // because that is what each month depreciates. The figure under test is
    // the RUNNING TOTAL of what has posted, which is a different number
    // that happens to coincide after one period.
    const card = screen.getByText('Written off so far').closest('div')!.parentElement!;
    expect(within(card).getByText('৳ 1,000.00')).toBeInTheDocument();
  });

  it('FR-114 review-before-post: recording one period asks the API for that row only', async () => {
    getAssetMock.mockResolvedValue(asset());
    getDepreciationScheduleMock.mockResolvedValue(schedule());
    postOnePeriodMock.mockResolvedValue({ posted: true, row: row(2, { status: 'POSTED' }) });
    const user = userEvent.setup();
    renderPage();

    const button = await screen.findByRole('button', { name: /^Record / });
    await user.click(button);

    // The FIRST period that is due and unposted — never the whole backlog,
    // and never a period whose month has not ended.
    await waitFor(() => expect(postOnePeriodMock).toHaveBeenCalledWith('row-2'));
  });

  it('an asset that does not depreciate says so instead of showing an empty table', async () => {
    getAssetMock.mockResolvedValue(asset({ depreciationMethod: 'NONE' }));
    getDepreciationScheduleMock.mockResolvedValue(
      schedule({
        asset: asset({ depreciationMethod: 'NONE' }),
        schedule: [],
        term: {
          months: 60,
          governedBy: 'USEFUL',
          usefulLifeMonths: 60,
          legalLifeMonths: null,
          explanation:
            'This asset does not depreciate. No schedule is generated and nothing will ever post against it.',
        },
      }),
    );
    renderPage();

    await waitFor(() =>
      expect(screen.getByText('This asset does not lose value')).toBeInTheDocument(),
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('an intangible is labelled amortization throughout', async () => {
    const patent = asset({
      assetClass: 'INTANGIBLE',
      name: 'Widget Patent',
      assetNumber: 'IA-0001',
      legalLifeMonths: 120,
    });
    getAssetMock.mockResolvedValue(patent);
    getDepreciationScheduleMock.mockResolvedValue(
      schedule({
        asset: patent,
        term: {
          months: 120,
          governedBy: 'LEGAL',
          usefulLifeMonths: 240,
          legalLifeMonths: 120,
          explanation: 'Amortized over 120 months (10 years) — its LEGAL life — because …',
        },
      }),
    );
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: /Amortization — Widget Patent/ }),
      ).toBeInTheDocument(),
    );
    // And the amount column is labelled for what it is, not for
    // depreciation.
    expect(within(screen.getByRole('table')).getByText('Amortization')).toBeInTheDocument();
  });

  it('a disposed asset offers no way to record or revise anything', async () => {
    const disposed = asset({ disposalJournalEntryId: 'entry-2', status: 'DISPOSED' });
    getAssetMock.mockResolvedValue(disposed);
    getDepreciationScheduleMock.mockResolvedValue(schedule({ asset: disposed }));
    renderPage();

    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /^Record / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change the terms' })).not.toBeInTheDocument();
  });

  it('revising the terms sends the COMPLETE set, never a partial one', async () => {
    getAssetMock.mockResolvedValue(asset());
    getDepreciationScheduleMock.mockResolvedValue(schedule());
    reviseDepreciationTermsMock.mockResolvedValue(schedule());
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Change the terms' }));
    const dialog = await screen.findByRole('dialog');
    const life = within(dialog).getByLabelText('Useful life (months)');
    await user.clear(life);
    await user.type(life, '36');
    await user.click(within(dialog).getByRole('button', { name: 'Rebuild the schedule' }));

    await waitFor(() =>
      // The schedule is regenerated from exactly these values, so a partial
      // update would rebuild it from terms the row does not hold.
      expect(reviseDepreciationTermsMock).toHaveBeenCalledWith('asset-1', {
        salvageValue: '0.00',
        usefulLifeMonths: 36,
        legalLifeMonths: null,
        depreciationMethod: 'STRAIGHT_LINE',
        totalExpectedUnits: null,
      }),
    );
  });

  it('refuses in Simple mode rather than showing a table full of Tier 1 words', async () => {
    getAssetMock.mockResolvedValue(asset());
    getDepreciationScheduleMock.mockResolvedValue(schedule());
    renderPage('SIMPLE');

    await waitFor(() =>
      expect(screen.getByText('This one is written for bookkeepers')).toBeInTheDocument(),
    );
    // Refused IN PLACE, and the schedule is not rendered at all — a dimmed
    // table would leak the very words the refusal exists to keep out.
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  /**
   * V-01, against a FULLY POPULATED payload.
   *
   * Worth being exact about what this proves, because the obvious reading
   * of a passing V-01 test here is wrong.
   *
   * This page refuses in Simple mode, so the tree V-01 walks is the
   * REFUSAL PANEL, not the schedule. That is the entire surface a
   * Simple-mode reader can reach, so it is the correct thing to hold to the
   * rule — but it means this test does NOT vouch for the table's
   * vocabulary and must not be cited as though it does. The table is
   * Accounting-only by deliberate decision (`ScheduleTable` hard-codes
   * "Posted"/"Scheduled", both Tier 1) and Tier 1 words are permitted
   * there.
   *
   * The populated payload is still the right input: it is what makes the
   * refusal prove it happens BEFORE the table is built rather than after.
   * An empty payload would let a page that renders the table and then
   * hides it pass identically.
   */
  it('V-01: nothing a Simple-mode reader can see uses a Tier 1 word', async () => {
    getAssetMock.mockResolvedValue(asset());
    getDepreciationScheduleMock.mockResolvedValue(
      schedule({
        schedule: [
          row(1, {
            status: 'POSTED',
            journalEntryId: 'je-1',
            postedAt: '2026-02-01T00:00:00.000Z',
          }),
          row(2),
          row(3, { status: 'SKIPPED', depreciationAmount: '0.00' }),
        ],
      }),
    );
    const { container } = renderPage('SIMPLE');

    await waitFor(() =>
      expect(screen.getByText('This one is written for bookkeepers')).toBeInTheDocument(),
    );
    expect(describeTier1Violations(findTier1Violations(container))).toBe('');
  });

  /**
   * A SKIPPED period produced no entry, so it must never read as one that
   * did. `ScheduleTable` has two states rather than three, so the page maps
   * SKIPPED onto "Scheduled" and says what actually happened in the period
   * label — honest, because nothing was posted.
   *
   * The failure this guards against is the tempting simplification:
   * mapping SKIPPED to "Posted" on the grounds that the period is finished
   * and needs no action. That reads as "this month's depreciation is in the
   * books" when no entry exists — the exact misreading the whole
   * posted/scheduled distinction exists to prevent.
   */
  it('a SKIPPED period never reads as posted, and says why it is empty', async () => {
    getAssetMock.mockResolvedValue(asset());
    getDepreciationScheduleMock.mockResolvedValue(
      schedule({
        schedule: [
          row(1, {
            status: 'POSTED',
            journalEntryId: 'je-1',
            postedAt: '2026-02-01T00:00:00.000Z',
          }),
          row(2, { status: 'SKIPPED', depreciationAmount: '0.00' }),
        ],
      }),
    );
    renderPage();

    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
    const table = within(screen.getByRole('table'));

    // Exactly one row posted — the SKIPPED one did not join it.
    expect(table.getAllByText('Posted')).toHaveLength(1);
    expect(table.getAllByText('Scheduled')).toHaveLength(1);
    // And the skipped row carries its own explanation, so "Scheduled" on a
    // month that has already ended does not just look like a backlog.
    expect(table.getByText(/nothing to post/)).toBeInTheDocument();
  });

  /**
   * TR-DEP-02 / FR-121. `GoverningLife` has a third value, `EQUAL`, because
   * when the two lives match the honest answer to "which governed" is
   * "both" — picking one to display would be a fact the system does not
   * have.
   *
   * The assertion is deliberately two-sided. The sentence must reach the
   * reader, AND the raw enum must not: `governedBy` rides on the DTO but is
   * rendered nowhere in the web app, by design — the server builds the
   * sentence next to the arithmetic it explains, so the UI never gets a
   * second vocabulary for it. A later change that "helpfully" surfaced the
   * enum as a badge would put the word EQUAL in front of a founder, and
   * this is what catches it.
   */
  it('an intangible whose two lives match says neither governs, and never shows the enum', async () => {
    const licence = asset({
      assetClass: 'INTANGIBLE',
      name: 'Software Licence',
      assetNumber: 'IA-0002',
      usefulLifeMonths: 60,
      legalLifeMonths: 60,
    });
    getAssetMock.mockResolvedValue(licence);
    getDepreciationScheduleMock.mockResolvedValue(
      schedule({
        asset: licence,
        schedule: [row(1, { governingLife: 'EQUAL' }), row(2, { governingLife: 'EQUAL' })],
        term: {
          months: 60,
          governedBy: 'EQUAL',
          usefulLifeMonths: 60,
          legalLifeMonths: 60,
          explanation:
            'Amortized over 60 months (5 years). Its legal life and its expected useful life are the same, so neither one governs over the other and the term is the same figure either way.',
        },
      }),
    );
    const { container } = renderPage();

    await waitFor(() => expect(screen.getByText(/neither one governs/)).toBeInTheDocument());
    // The enum spelling itself, in any casing, reaches no reader.
    expect(container.textContent).not.toMatch(/\bEQUAL\b/i);
  });
});

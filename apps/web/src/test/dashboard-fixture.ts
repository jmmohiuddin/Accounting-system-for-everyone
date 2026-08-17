import type { DashboardDto, FounderProfileDto, MoneySnapshotDto, RunwayDto } from '@nfos/shared';

/**
 * Fixtures for the `/dashboard` payload.
 *
 * Exists because `MoneySnapshotDto` grew `totalLiabilities`, `totalEquity`
 * and `positionTiesOut` (FR-174) and every suite that had spelled the DTO
 * out inline broke at once — four files, one field. The widgets read the
 * whole payload, so a fixture that omits a field does not fail as a type
 * error in a test's own assertions; it fails deep inside `formatMoney`,
 * which is the least informative place a missing field can surface.
 *
 * Returns real DTOs rather than casts, so the next field added to the
 * contract breaks HERE — in one place, at the line that has to choose a
 * sensible default — instead of in every suite that happened to render a
 * dashboard.
 *
 * ── Why the defaults tie out ────────────────────────────────────────────
 *
 * `totalAssets − totalLiabilities === totalEquity === totalNetWorth`, which
 * is the accounting equation every posted entry guarantees (BR-01). A
 * default fixture that did NOT balance would make the widget's "these two
 * figures don't agree" alert the normal case across the suite, and a
 * warning that fires in every test is a warning nobody reads. Tests that
 * want the broken ledger ask for it explicitly.
 *
 * The money locations sum to `totalLiquid`, and `totalLiquid` is strictly
 * LESS than `totalAssets` — cash is a component of assets, not an addend
 * beside them, and a fixture where the two are equal cannot tell the two
 * readings apart.
 */
export function makeMoneySnapshot(overrides: Partial<MoneySnapshotDto> = {}): MoneySnapshotDto {
  return {
    moneyLocations: [
      { moneyAccountId: 'ma1', name: 'Main Bank', type: 'BANK', balance: '120000.00' },
      { moneyAccountId: 'ma2', name: 'Office Cash', type: 'CASH', balance: '30000.00' },
    ],
    totalLiquid: '150000.00',
    // 1,50,000 liquid + a 30,000 van.
    totalAssets: '180000.00',
    totalLiabilities: '40000.00',
    totalEquity: '140000.00',
    totalNetWorth: '140000.00',
    positionTiesOut: true,
    ...overrides,
  };
}

/**
 * `runwayMonths` is a string, not a number, and it is `null` rather than a
 * large number when there is no expense history to divide by (CF-02,
 * FR-164). Both facts are easy to get wrong from memory, which is the other
 * reason this lives in one place.
 */
export function makeRunway(overrides: Partial<RunwayDto> = {}): RunwayDto {
  return {
    liquidBalance: '150000.00',
    avgMonthlyExpense: '30000.00',
    runwayMonths: '5.0',
    ...overrides,
  };
}

export function makeFounderProfile(overrides: Partial<FounderProfileDto> = {}): FounderProfileDto {
  return {
    founderId: 'f1',
    founderName: 'Abul Bashar Maruf',
    capitalBalance: '100000.00',
    profitShareBalance: '40000.00',
    totalEquity: '140000.00',
    ...overrides,
  };
}

export function makeDashboard(overrides: Partial<DashboardDto> = {}): DashboardDto {
  return {
    moneySnapshot: makeMoneySnapshot(),
    founderEquity: [makeFounderProfile()],
    runway: makeRunway(),
    ...overrides,
  };
}

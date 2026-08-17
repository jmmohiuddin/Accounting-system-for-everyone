import type { MoneyString } from '../common.js';
import type { MoneyAccountType } from '../enums.js';

/** Distinct from MoneyAccountDto — Balance Engine's per-location figure
 * has no `archivedAt` and keys on `moneyAccountId`, not `id`. */
export interface MoneyLocationBalanceDto {
  moneyAccountId: string;
  name: string;
  type: MoneyAccountType;
  balance: MoneyString;
}

/**
 * The founder's position at a point in time (FR-174) — what you own, what
 * you owe, what is left, and the net.
 *
 * `totalAssets` used to mean "the balance of the fixed-asset account", and
 * `totalNetWorth` used to mean "liquid plus that". It now means every
 * asset, and the net worth is a real subtraction — see
 * `financial-calculation-service/types.ts` for why the old figure was
 * always the higher of the two net worths on screen.
 */
export interface MoneySnapshotDto {
  moneyLocations: MoneyLocationBalanceDto[];
  /** A component of `totalAssets`, never something to add beside it. */
  totalLiquid: MoneyString;
  totalAssets: MoneyString;
  totalLiabilities: MoneyString;
  /** Derived independently of `totalNetWorth`, so that the two agreeing is
   * evidence rather than a tautology. */
  totalEquity: MoneyString;
  totalNetWorth: MoneyString;
  /** False can only mean the ledger was edited outside the application.
   * The client must say so rather than choose a figure. */
  positionTiesOut: boolean;
}

export interface RunwayDto {
  liquidBalance: MoneyString;
  avgMonthlyExpense: MoneyString;
  /** Null means "undefined / effectively infinite" (avg expense is zero)
   * — never a manufactured large number. */
  runwayMonths: string | null;
}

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

export interface MoneySnapshotDto {
  moneyLocations: MoneyLocationBalanceDto[];
  totalLiquid: MoneyString;
  totalAssets: MoneyString;
  totalNetWorth: MoneyString;
}

export interface RunwayDto {
  liquidBalance: MoneyString;
  avgMonthlyExpense: MoneyString;
  /** Null means "undefined / effectively infinite" (avg expense is zero)
   * — never a manufactured large number. */
  runwayMonths: string | null;
}

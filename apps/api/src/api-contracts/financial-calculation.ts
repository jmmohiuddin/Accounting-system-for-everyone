import type { MoneyAccountType } from '@prisma/client';
import type { MoneyAccountBalance } from '../services/balance-engine/types.js';
import type {
  MoneySnapshot,
  RunwayFigure,
} from '../services/financial-calculation-service/types.js';
import { toMoneyString } from './common.js';

/** Distinct from MoneyAccountDto (money-account.ts): Balance Engine's
 * per-location figure has no `archivedAt` (already filtered to active-only)
 * and keys on `moneyAccountId`, not `id` — a real, different shape, not
 * interchangeable, so it gets its own DTO rather than a false-fit reuse. */
export interface MoneyLocationBalanceDto {
  moneyAccountId: string;
  name: string;
  type: MoneyAccountType;
  balance: string;
}

export interface MoneySnapshotDto {
  moneyLocations: MoneyLocationBalanceDto[];
  totalLiquid: string;
  totalAssets: string;
  totalNetWorth: string;
}

function toMoneyLocationBalanceDto(location: MoneyAccountBalance): MoneyLocationBalanceDto {
  return {
    moneyAccountId: location.moneyAccountId,
    name: location.name,
    type: location.type,
    balance: toMoneyString(location.balance),
  };
}

export interface RunwayDto {
  liquidBalance: string;
  avgMonthlyExpense: string;
  /** Null means "undefined / effectively infinite" (avg expense is
   * zero) — never a manufactured large number. See RunwayFigure's own doc. */
  runwayMonths: string | null;
}

export function toMoneySnapshotDto(snapshot: MoneySnapshot): MoneySnapshotDto {
  return {
    moneyLocations: snapshot.moneyLocations.map(toMoneyLocationBalanceDto),
    totalLiquid: toMoneyString(snapshot.totalLiquid),
    totalAssets: toMoneyString(snapshot.totalAssets),
    totalNetWorth: toMoneyString(snapshot.totalNetWorth),
  };
}

export function toRunwayDto(runway: RunwayFigure): RunwayDto {
  return {
    liquidBalance: toMoneyString(runway.liquidBalance),
    avgMonthlyExpense: toMoneyString(runway.avgMonthlyExpense),
    runwayMonths: runway.runwayMonths ? runway.runwayMonths.toFixed(1) : null,
  };
}

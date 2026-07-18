import type { MoneyLocationBalanceDto, MoneySnapshotDto, RunwayDto } from '@nfos/shared';
import type { MoneyAccountBalance } from '../services/balance-engine/types.js';
import type {
  MoneySnapshot,
  RunwayFigure,
} from '../services/financial-calculation-service/types.js';
import { toMoneyString } from './common.js';

export type { MoneyLocationBalanceDto, MoneySnapshotDto, RunwayDto };

function toMoneyLocationBalanceDto(location: MoneyAccountBalance): MoneyLocationBalanceDto {
  return {
    moneyAccountId: location.moneyAccountId,
    name: location.name,
    type: location.type,
    balance: toMoneyString(location.balance),
  };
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

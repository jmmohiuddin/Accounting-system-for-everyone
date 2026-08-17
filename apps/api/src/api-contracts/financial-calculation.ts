import type {
  AttentionItemDto,
  MoneyLocationBalanceDto,
  MoneySnapshotDto,
  NeedsAttentionDto,
  RunwayDto,
} from '@nfos/shared';
import type { MoneyAccountBalance } from '../services/balance-engine/types.js';
import type {
  AttentionItem,
  MoneySnapshot,
  RunwayFigure,
} from '../services/financial-calculation-service/types.js';
import { toMoneyString } from './common.js';

export type {
  AttentionItemDto,
  MoneyLocationBalanceDto,
  MoneySnapshotDto,
  NeedsAttentionDto,
  RunwayDto,
};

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
    totalLiabilities: toMoneyString(snapshot.totalLiabilities),
    totalEquity: toMoneyString(snapshot.totalEquity),
    totalNetWorth: toMoneyString(snapshot.totalNetWorth),
    positionTiesOut: snapshot.positionTiesOut,
  };
}

/**
 * A field-for-field copy, and that is the point (FR-176).
 *
 * Every other mapper in this directory converts something — a `Decimal` to
 * a fixed-2dp string, a `Date` to ISO. This one converts nothing, because
 * an attention item holds no figure this layer derived: `amount` is
 * whatever the owning service already computed and rounded. Written out
 * explicitly rather than as a spread so that adding a field to the service
 * type does not silently leak it onto the wire.
 */
export function toAttentionItemDto(item: AttentionItem): AttentionItemDto {
  return {
    id: item.id,
    kind: item.kind,
    severity: item.severity,
    title: item.title,
    whatToDo: item.whatToDo,
    actionLabel: item.actionLabel,
    actionHref: item.actionHref,
    count: item.count,
    amount: item.amount,
  };
}

export function toNeedsAttentionDto(items: AttentionItem[], checkedAt: Date): NeedsAttentionDto {
  return { checkedAt: checkedAt.toISOString(), items: items.map(toAttentionItemDto) };
}

export function toRunwayDto(runway: RunwayFigure): RunwayDto {
  return {
    liquidBalance: toMoneyString(runway.liquidBalance),
    avgMonthlyExpense: toMoneyString(runway.avgMonthlyExpense),
    runwayMonths: runway.runwayMonths ? runway.runwayMonths.toFixed(1) : null,
  };
}

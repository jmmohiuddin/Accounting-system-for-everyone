import { useQuery } from '@tanstack/react-query';
import { clientDueApi, financialApi, vendorDueApi } from '@/api';
import { formatMoney, formatRatio, NOT_MEANINGFUL } from '@/lib/format-money.js';
import { queryKeys } from '@/query';
import type { FigureKey } from './glossary-content.js';

/**
 * The reader's own number, beside the explanation of what the word means.
 *
 * **Principle A6.** Every figure here is one the API already computed and
 * sent. This module picks which response field to read and hands it to the
 * shared formatter — it never adds, subtracts, rounds or derives anything.
 * If a figure a term wants does not exist on an endpoint, the term simply
 * shows no figure; it never gets one assembled on the client.
 *
 * Queries are gated on `enabled`, so a page carrying twenty term tooltips
 * makes zero extra requests until someone actually opens one. The query keys
 * come from the shared factory, so an open tooltip reads the same cache
 * entry the page it sits on already filled.
 */

export interface TermFigure {
  /** What the number is, in words — never a bare figure with no label. */
  label: string;
  /** Already formatted for display. */
  value: string;
}

export type TermFigureState =
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; figure: TermFigure };

const CLIENT_DUE_FIGURES: FigureKey[] = ['owed-to-you-total', 'owed-to-you-overdue'];
const VENDOR_DUE_FIGURES: FigureKey[] = ['you-owe-total'];
const SNAPSHOT_FIGURES: FigureKey[] = ['money-on-hand', 'total-assets', 'total-owed', 'net-worth'];
const RUNWAY_FIGURES: FigureKey[] = ['runway-months', 'usual-monthly-costs'];

export function useTermFigure(figure: FigureKey | undefined, enabled: boolean): TermFigureState {
  const wants = (keys: FigureKey[]) => enabled && figure !== undefined && keys.includes(figure);

  const clientDue = useQuery({
    queryKey: queryKeys.clientDue.report(),
    queryFn: () => clientDueApi.getClientDueReport(),
    enabled: wants(CLIENT_DUE_FIGURES),
  });
  const vendorDue = useQuery({
    queryKey: queryKeys.vendorDue.report(),
    queryFn: () => vendorDueApi.getVendorDueReport(),
    enabled: wants(VENDOR_DUE_FIGURES),
  });
  const snapshot = useQuery({
    queryKey: queryKeys.financial.moneySnapshot,
    queryFn: () => financialApi.getMoneySnapshot(),
    enabled: wants(SNAPSHOT_FIGURES),
  });
  const runway = useQuery({
    queryKey: queryKeys.financial.runway(undefined),
    queryFn: () => financialApi.getRunway(),
    enabled: wants(RUNWAY_FIGURES),
  });

  if (figure === undefined || !enabled) return { status: 'none' };

  switch (figure) {
    case 'owed-to-you-total':
      return fromQuery(clientDue, (data) => ({
        label: 'Owed to you right now',
        value: formatMoney(data.companyTotalDue),
      }));
    case 'owed-to-you-overdue':
      return fromQuery(clientDue, (data) => ({
        label: 'Past its due date right now',
        value: formatMoney(data.overdueTotal),
      }));
    case 'you-owe-total':
      return fromQuery(vendorDue, (data) => ({
        label: 'You owe right now',
        value: formatMoney(data.companyTotalDue),
      }));
    case 'money-on-hand':
      return fromQuery(snapshot, (data) => ({
        label: 'Across every place you keep money',
        value: formatMoney(data.totalLiquid),
      }));
    case 'total-assets':
      return fromQuery(snapshot, (data) => ({
        label: 'Everything you own, today',
        value: formatMoney(data.totalAssets),
      }));
    case 'total-owed':
      return fromQuery(snapshot, (data) => ({
        label: 'Everything you owe, today',
        value: formatMoney(data.totalLiabilities),
      }));
    case 'net-worth':
      return fromQuery(snapshot, (data) => ({
        label: 'Your share, today',
        value: formatMoney(data.totalNetWorth),
      }));
    case 'usual-monthly-costs':
      return fromQuery(runway, (data) => ({
        label: 'What a typical month has cost you lately',
        value: formatMoney(data.avgMonthlyExpense),
      }));
    case 'runway-months':
      return fromQuery(runway, (data) => ({
        label: 'At your usual monthly costs',
        // `runwayMonths` is null when there is nothing to divide by. FR-164:
        // that is "not meaningful", never a zero and never a large number.
        value:
          data.runwayMonths === null ? NOT_MEANINGFUL : `${formatRatio(data.runwayMonths)} months`,
      }));
    default:
      return { status: 'none' };
  }
}

interface QueryLike<T> {
  data: T | undefined;
  isError: boolean;
}

function fromQuery<T>(query: QueryLike<T>, build: (data: T) => TermFigure): TermFigureState {
  if (query.isError) return { status: 'error' };
  if (query.data === undefined) return { status: 'loading' };
  return { status: 'ready', figure: build(query.data) };
}

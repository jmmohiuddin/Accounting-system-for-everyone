import { useQuery } from '@tanstack/react-query';
import type { AgingBucketLabel } from '@nfos/shared';
import {
  getApAging,
  getApAgingDetail,
  getArAging,
  getArAgingDetail,
} from '@/api/endpoints/aging.js';

/**
 * AR aging (FR-75) and AP aging (FR-83).
 *
 * ── Why these keys are not in `src/query/keys.ts` yet ───────────────────
 *
 * `keys.ts` is serialised through the team lead this pass, so the factories
 * live here for now and the exact block to fold into `queryKeys` is in the
 * report. They are deliberately nested under the existing `['client-due']`
 * and `['vendor-due']` prefixes rather than given roots of their own, so
 * every mutation that already invalidates those prefixes — recording a
 * receipt, archiving an invoice, recording a payment — invalidates the
 * aging report too. An aging report that survived a receipt would show a
 * balance the user just cleared.
 *
 * ── `asOf` is part of the key, and that is the point ────────────────────
 *
 * Aging at two different dates is two different reports. Caching them under
 * one key would serve yesterday's answer for today's question, which on
 * this particular report is indistinguishable from a wrong answer.
 */
export const agingKeys = {
  ar: (asOf: string) => ['client-due', 'aging', { asOf }] as const,
  arDetail: (asOf: string, partyId: string, bucket: AgingBucketLabel) =>
    ['client-due', 'aging', 'detail', { asOf, partyId, bucket }] as const,
  ap: (asOf: string) => ['vendor-due', 'aging', { asOf }] as const,
  apDetail: (asOf: string, partyId: string, bucket: AgingBucketLabel) =>
    ['vendor-due', 'aging', 'detail', { asOf, partyId, bucket }] as const,
};

export function useArAging(asOf: string) {
  return useQuery({
    queryKey: agingKeys.ar(asOf),
    queryFn: () => getArAging(asOf),
    enabled: asOf.length > 0,
  });
}

/** T-07 drill-through. Disabled until a cell is actually opened — the grid
 * has up to five cells per party and pre-fetching every one of them would
 * be a request per figure nobody has asked about. */
export function useArAgingDetail(
  asOf: string,
  selection: { partyId: string; bucket: AgingBucketLabel } | null,
) {
  return useQuery({
    queryKey: agingKeys.arDetail(asOf, selection?.partyId ?? '', selection?.bucket ?? 'CURRENT'),
    queryFn: () =>
      getArAgingDetail({ asOf, partyId: selection!.partyId, bucket: selection!.bucket }),
    enabled: Boolean(selection) && asOf.length > 0,
  });
}

export function useApAging(asOf: string) {
  return useQuery({
    queryKey: agingKeys.ap(asOf),
    queryFn: () => getApAging(asOf),
    enabled: asOf.length > 0,
  });
}

export function useApAgingDetail(
  asOf: string,
  selection: { partyId: string; bucket: AgingBucketLabel } | null,
) {
  return useQuery({
    queryKey: agingKeys.apDetail(asOf, selection?.partyId ?? '', selection?.bucket ?? 'CURRENT'),
    queryFn: () =>
      getApAgingDetail({ asOf, partyId: selection!.partyId, bucket: selection!.bucket }),
    enabled: Boolean(selection) && asOf.length > 0,
  });
}

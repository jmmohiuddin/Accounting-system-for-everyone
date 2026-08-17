import { useQuery } from '@tanstack/react-query';
import { exportsApi } from '@/api';
import type { AccountantPackParams } from '@/api/endpoints/exports.js';
import { queryKeys } from '../keys.js';

/**
 * FR-203 — the Accountant Pack for a period.
 *
 * `enabled` on both dates: a pack with half a period would be a
 * guaranteed 400 fired on every keystroke while a date is being typed in.
 */
export function useAccountantPack(params: AccountantPackParams) {
  return useQuery({
    queryKey: queryKeys.exports.accountantPack({ ...params }),
    queryFn: () => exportsApi.getAccountantPack(params),
    enabled: Boolean(params.startDate && params.endDate),
  });
}

/**
 * FR-204 — every business record.
 *
 * `enabled: false` by default: this is the largest response the API can
 * produce and nobody wants it as a side effect of opening a screen. The
 * page calls `refetch()` when the founder asks for it.
 */
export function useDataExport() {
  return useQuery({
    queryKey: queryKeys.exports.data,
    queryFn: () => exportsApi.getDataExport(),
    enabled: false,
    gcTime: 0,
  });
}

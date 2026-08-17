import { useQuery } from '@tanstack/react-query';
import { ratiosApi } from '@/api';
import type { RatioPeriodParams } from '@/api/endpoints/ratios.js';

/**
 * Financial ratios (M17).
 *
 * Keyed on the period alone — there is no basis to vary by (see the API
 * endpoint), so folding one into the key would create cache entries that
 * can never differ.
 */
export function useRatios(params: RatioPeriodParams) {
  return useQuery({
    queryKey: ['ratios', params] as const,
    queryFn: () => ratiosApi.getRatios(params),
    enabled: Boolean(params.startDate && params.endDate),
  });
}

/**
 * FR-163 — the twelve-period trend, fetched only when a reader asks for it.
 *
 * `enabled` is a parameter rather than derived from the dates, because the
 * cost is the whole reason this is a second request: the trend produces
 * roughly three dozen statements, and firing it alongside the ratio screen
 * would make every visit pay for a chart most visits do not open.
 */
export function useRatioTrend(params: RatioPeriodParams & { periods?: number }, enabled: boolean) {
  return useQuery({
    queryKey: ['ratios', 'trend', params] as const,
    queryFn: () => ratiosApi.getRatioTrend(params),
    enabled: enabled && Boolean(params.startDate && params.endDate),
  });
}

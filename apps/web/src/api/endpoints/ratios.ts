import type { RatioReportDto, RatioTrendReportDto } from '@nfos/shared';
import { request } from '../http.js';

/**
 * Financial ratios (M17, FR-160…FR-166).
 *
 * No `basis` parameter, matching the API: a ratio divides a period's
 * earnings by a position's balances, and this system produces no
 * money-movement Balance Sheet for the second half of that to come from.
 * The API refuses the parameter rather than accepting and discarding it, so
 * there is nothing here to pass.
 */

export interface RatioPeriodParams {
  startDate: string;
  endDate: string;
}

export function getRatios(params: RatioPeriodParams): Promise<RatioReportDto> {
  return request<RatioReportDto>('/ratios', { query: { ...params } });
}

/**
 * FR-163 — the same ratios over the last twelve periods.
 *
 * A separate call because it is a separate cost: one period's ratios need
 * three statements and the trend needs roughly three dozen. Nothing fetches
 * this until a reader asks for it.
 */
export function getRatioTrend(
  params: RatioPeriodParams & { periods?: number },
): Promise<RatioTrendReportDto> {
  return request<RatioTrendReportDto>('/ratios/trend', { query: { ...params } });
}

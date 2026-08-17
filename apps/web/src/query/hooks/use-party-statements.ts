import { useQuery } from '@tanstack/react-query';
import {
  getCustomerStatement,
  getVendorStatement,
  type StatementPeriodParams,
} from '@/api/endpoints/party-statements.js';

/**
 * Statements of account — FR-76 and FR-84.
 *
 * Keyed under the existing `['client-due']` / `['vendor-due']` prefixes for
 * the same reason the aging keys are (see `use-aging.ts`): a statement that
 * survived the receipt that settled its last line would be showing a
 * balance the reader has already cleared.
 *
 * The period is part of the key. A statement for September and a statement
 * for the year are different documents with different opening balances,
 * and one cache entry for both would hand a reader the wrong one.
 */
export const partyStatementKeys = {
  customer: (clientId: string, period: StatementPeriodParams) =>
    ['client-due', 'statement', clientId, period] as const,
  vendor: (vendorId: string, period: StatementPeriodParams) =>
    ['vendor-due', 'statement', vendorId, period] as const,
};

export function useCustomerStatement(clientId: string | undefined, period: StatementPeriodParams) {
  return useQuery({
    queryKey: partyStatementKeys.customer(clientId ?? '', period),
    queryFn: () => getCustomerStatement(clientId!, period),
    enabled: Boolean(clientId) && Boolean(period.from) && Boolean(period.to),
  });
}

export function useVendorStatement(vendorId: string | undefined, period: StatementPeriodParams) {
  return useQuery({
    queryKey: partyStatementKeys.vendor(vendorId ?? '', period),
    queryFn: () => getVendorStatement(vendorId!, period),
    enabled: Boolean(vendorId) && Boolean(period.from) && Boolean(period.to),
  });
}

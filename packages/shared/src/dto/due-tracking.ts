import type { MoneyString } from '../common.js';

/** Genuinely shared infrastructure between Client Due (§14.1) and
 * Vendor Due (§14.2), per founder decision 2026-07-23: due/aging
 * calculation, and the wire shapes that describe their results, are
 * shared; repositories, CRUD services, and unit-of-work stay separate. */

export type DueStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';

export type AgingBucketLabel = 'CURRENT' | '1-30' | '31-60' | '61-90' | '90+';

export interface AgingBucketDto {
  label: AgingBucketLabel;
  amount: MoneyString;
}

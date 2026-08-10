import type { IsoDateString, MoneyString } from '../common.js';
import type { BudgetStatus } from '../enums.js';

/** Budget (Architecture §16, founder decision 2026-08-10). One row per
 * EXPENSE category (Chart of Accounts entry) per calendar month -- no
 * recurring/auto-copy-forward/templates. Never posts to the ledger and
 * never blocks a posting (EX-07: "nudge, don't block"). `used`,
 * `remaining`, `usedPercentage` and `status` are always computed live
 * server-side from actual expense activity -- never stored, never
 * computed in the frontend. */

export interface BudgetDto {
  id: string;
  categoryAccountId: string;
  categoryAccountCode: string;
  categoryAccountName: string;
  /** The 1st of the target month, e.g. "2026-08-01". */
  month: IsoDateString;
  amount: MoneyString;
  used: MoneyString;
  remaining: MoneyString;
  /** Rounded to 1 decimal place; not clamped -- can exceed 100. */
  usedPercentage: number;
  status: BudgetStatus;
  createdByFounderId: string;
  archivedAt: IsoDateString | null;
  createdAt: IsoDateString;
}

export interface CreateBudgetInputDto {
  categoryAccountCode: string;
  /** YYYY-MM. */
  month: string;
  amount: string;
}

export interface UpdateBudgetInputDto {
  amount: string;
}

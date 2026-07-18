import type { IsoDateString } from '../common.js';
import type { AccountType, EquitySubtype } from '../enums.js';

export interface AccountSummaryDto {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  equitySubtype: EquitySubtype | null;
  founderId: string | null;
  archivedAt: IsoDateString | null;
}

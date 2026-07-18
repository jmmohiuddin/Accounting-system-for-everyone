import type { IsoDateString, MoneyString } from '../common.js';
import type { MoneyAccountType } from '../enums.js';

export interface MoneyAccountDto {
  id: string;
  type: MoneyAccountType;
  name: string;
  balance: MoneyString;
  archivedAt: IsoDateString | null;
}

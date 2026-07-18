import type { IsoDateString, MoneyString } from '../common.js';
import type { JournalEntryType } from '../enums.js';

export interface TimelineEntryDto {
  id: string;
  referenceNumber: string;
  entryType: JournalEntryType;
  date: IsoDateString;
  description: string;
  /** Nullable — not every entry has a single meaningful headline figure.
   * `null` means "no figure," never "figure is zero." */
  amount: MoneyString | null;
  founderId: string | null;
  reversalOfEntryId: string | null;
}

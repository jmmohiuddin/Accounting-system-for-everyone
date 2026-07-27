import type { IsoDateString, MoneyString } from '../common.js';
import type { AssetCategory, AssetStatus } from '../enums.js';

/** Company Asset Register (Architecture §13, founder decisions
 * 2026-07-27). V1 scope: acquisition, disposal, status, classification,
 * tags, search. Depreciation (AS-03/AS-04) is explicitly deferred, so
 * every asset's net book value equals its original `cost` for as long
 * as this module exists in its current form.
 *
 * An Asset's own acquisition already moves the ledger (unlike Invoice/
 * Bill, which are metadata-only until a child Receipt/Payment posts) —
 * `acquisitionJournalEntryId` is mandatory from the moment the row
 * exists. `disposalJournalEntryId` is nullable and set exactly once
 * (founder decision: "Each asset can only be disposed once"). */

export interface AssetDto {
  id: string;
  name: string;
  category: AssetCategory;
  status: AssetStatus;
  purchaseDate: IsoDateString;
  /** Original cost — with depreciation deferred, this is also the
   * asset's net book value for the entire lifetime of this module. */
  cost: MoneyString;
  notes: string | null;
  acquisitionJournalEntryId: string;
  createdByFounderId: string;
  disposalJournalEntryId: string | null;
  disposalProceeds: MoneyString | null;
  disposedAt: IsoDateString | null;
  disposedByFounderId: string | null;
  archivedAt: IsoDateString | null;
  createdAt: IsoDateString;
}

export interface CreateAssetInputDto {
  name: string;
  category: AssetCategory;
  /** YYYY-MM-DD; defaults to today. */
  purchaseDate?: string;
  cost: string;
  /** Which Money Location funded the purchase. */
  moneyAccountId: string;
  notes?: string;
}

/** Non-financial edits only. `status` is restricted to IN_USE/IDLE here
 * -- SOLD/DISPOSED only ever happen through the Dispose action. */
export interface UpdateAssetInputDto {
  name?: string;
  category?: AssetCategory;
  notes?: string;
  status?: Extract<AssetStatus, 'IN_USE' | 'IDLE'>;
}

export interface DisposeAssetInputDto {
  /** '0.00' for a scrapped/donated asset with no proceeds. */
  disposalProceeds: string;
  /** Required only when disposalProceeds > 0. */
  moneyAccountId?: string;
  targetStatus: Extract<AssetStatus, 'SOLD' | 'DISPOSED'>;
  /** YYYY-MM-DD; defaults to today. */
  entryDate?: string;
}

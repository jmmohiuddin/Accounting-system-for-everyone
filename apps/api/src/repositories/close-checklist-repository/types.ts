import type { ChecklistItemStatus, CloseChecklistItem } from '@prisma/client';

export interface CloseChecklistItemCreateData {
  id: string;
  closeRunId: string;
  /** Stable machine key (`RECONCILE_MONEY_LOCATIONS`, `LOCK_PERIOD`...) so
   * the UI and the engine agree without matching on prose. */
  itemKey: string;
  label: string;
  sequence: number;
}

export interface CloseChecklistItemUpdateData {
  status?: ChecklistItemStatus;
  /** Explicit `null` clears a stale blocker; omitting it leaves the stored
   * value untouched. */
  blockerReason?: string | null;
  skipReason?: string | null;
  completedAt?: Date | null;
}

/**
 * Persistence for the close checklist (FR-140). Knows nothing about which
 * items exist, what order they depend on each other in, or what blocks
 * one -- that is Close Service's, and deliberately so: the item set grows
 * as engines land (depreciation, inventory, amortization), and a
 * repository that hard-coded today's five would have to be edited for
 * every one of them.
 */
export interface CloseChecklistRepository {
  createMany(items: CloseChecklistItemCreateData[]): Promise<void>;
  /** Ordered by `sequence` -- the dependency order IS the display order
   * (FR-140), so no caller should ever have to re-sort. */
  findByCloseRun(closeRunId: string): Promise<CloseChecklistItem[]>;
  findByKey(closeRunId: string, itemKey: string): Promise<CloseChecklistItem | null>;
  update(id: string, data: CloseChecklistItemUpdateData): Promise<CloseChecklistItem>;
}

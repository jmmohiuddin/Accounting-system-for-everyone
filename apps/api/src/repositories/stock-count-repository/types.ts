import type { InventorySystem, Prisma, StockCount, StockCountLine } from '@prisma/client';

export interface CreateStockCountData {
  id: string;
  countDate: Date;
  inventorySystem: InventorySystem;
  notes?: string | null;
  createdByFounderId: string;
}

export interface CreateStockCountLineData {
  id: string;
  stockCountId: string;
  productId: string;
  expectedQuantity: Prisma.Decimal;
  expectedValue: Prisma.Decimal;
  countedQuantity: Prisma.Decimal;
  countedValue: Prisma.Decimal;
  variance: Prisma.Decimal;
  varianceValue: Prisma.Decimal;
}

export interface StockCountWithLines extends StockCount {
  lines: (StockCountLine & { product: { id: string; sku: string; name: string } })[];
}

/**
 * Persistence for the physical count (FR-96, IE-08).
 *
 * ── Why the lines are REPLACED rather than edited ──────────────────────
 *
 * A count in progress is a working document: the founder walks the shelves,
 * types what they find, corrects a miscount, walks back. Editing line by
 * line would mean the expected side of a line written on Monday sits beside
 * one written on Wednesday, and the two were computed against different
 * stock. So an open count's lines are written as a set, and the whole set
 * carries one moment.
 *
 * Once COMPLETED nothing may change, and `replaceLines` refuses — that is
 * the same rule the ledger has, for the same reason: a completed count has
 * an adjustment entry behind it, and the entry is immutable.
 */
export interface StockCountRepository {
  create(data: CreateStockCountData): Promise<StockCount>;
  findById(id: string): Promise<StockCount | null>;
  findWithLines(id: string): Promise<StockCountWithLines | null>;
  findMany(limit?: number): Promise<StockCount[]>;

  /** Writes the whole set of lines, replacing whatever was there.
   * Refuses — returns false and writes nothing — for a COMPLETED count. */
  replaceLines(stockCountId: string, lines: CreateStockCountLineData[]): Promise<boolean>;

  /**
   * Closes the count and links its adjustment entry.
   *
   * Conditional on the count not already being COMPLETED, and REPORTS
   * whether it matched — the same shape `DepreciationScheduleRepository`
   * gives `markPosted`, and for the same reason: check and write are one
   * statement, so two callers cannot both close the same count and produce
   * two shrinkage entries for one shelf.
   */
  markCompleted(
    id: string,
    data: { journalEntryId: string | null; completedAt: Date },
  ): Promise<boolean>;
}

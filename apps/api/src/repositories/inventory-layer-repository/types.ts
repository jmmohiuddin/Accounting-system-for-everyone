import type { InventoryLayer, Prisma } from '@prisma/client';

export interface CreateInventoryLayerData {
  id: string;
  productId: string;
  acquiredAt: Date;
  sourceType: string;
  sourceId: string;
  quantityIn: Prisma.Decimal | string;
  unitCost: Prisma.Decimal | string;
  totalCost: Prisma.Decimal | string;
  serialNumber?: string | null;
}

export interface ConsumeLayerData {
  quantity: Prisma.Decimal;
  cost: Prisma.Decimal;
}

/** One product's position, derived from movements rather than read off the
 * layer columns — see `valuationAsOf`. */
export interface LayerValuationRow {
  productId: string;
  quantity: Prisma.Decimal;
  value: Prisma.Decimal;
}

/**
 * Persistence for cost layers (IE-03, TR-INV-02, TR-INV-03).
 *
 * ── Where the concurrency guarantee actually lives ─────────────────────
 *
 * TR-INV-02: "Layer selection runs inside the posting transaction under
 * SERIALIZABLE, with the product's layers locked, so two concurrent sales
 * cannot consume the same units." That is three defences, not one, and
 * each holds on its own — the same three-layer discipline
 * `DepreciationScheduleRepository` documents for never posting a period
 * twice:
 *
 *   1. `lockProductLayers` takes a row lock on every layer of the product
 *      before any of them is read for costing. The second sale of the last
 *      unit WAITS rather than reading a quantity that is about to change.
 *   2. `consume` is CONDITIONAL on the layer still holding the quantity it
 *      is being asked for, in ONE statement, and REPORTS whether it
 *      matched. Check and write cannot be separated, so two callers that
 *      somehow both got past (1) cannot both succeed at (2).
 *   3. `inventory_layers_quantity_remaining_check` — a CHECK constraint in
 *      the database. With every line of application code above removed, a
 *      layer still cannot go negative.
 *
 * (1) alone would be enough under SERIALIZABLE, which would abort one of
 * the two transactions; it is here so the common case waits and succeeds
 * rather than failing and needing a retry, and (2) and (3) are what make
 * the guarantee independent of the isolation level being what we think it
 * is.
 */
export interface InventoryLayerRepository {
  create(data: CreateInventoryLayerData): Promise<InventoryLayer>;

  /**
   * Locks every layer of one product for the rest of the transaction.
   *
   * MUST be called before reading layers for costing. Not folded into
   * `findOpenLayers` because a read-only caller — the valuation report, the
   * method-comparison preview — must not take write locks on a shopkeeper's
   * whole catalogue just to display a number.
   */
  lockProductLayers(productId: string): Promise<void>;

  /** Layers with stock still in them, oldest first. The input to every
   * costing decision. */
  findOpenLayers(productId: string): Promise<InventoryLayer[]>;

  /** Every layer, open or empty, oldest first — the layer detail FR-97
   * requires the valuation report to show. */
  findAllLayers(productId: string): Promise<InventoryLayer[]>;

  /** The named layers in ONE query — consumption history rendering, where
   * one movement may have swept many layers and a query per layer would be
   * a round trip per row. Order is not meaningful here: callers look the
   * results up by id, they do not iterate them in sequence. */
  findByIds(ids: string[]): Promise<InventoryLayer[]>;

  /**
   * Takes quantity and cost out of one layer.
   *
   * Conditional on the layer still holding at least that much, and returns
   * whether it matched — defence (2) above. A `false` means another
   * transaction got there first, and the caller must roll its own work back
   * rather than proceeding on a costing that is no longer true.
   */
  consume(layerId: string, data: ConsumeLayerData): Promise<boolean>;

  /**
   * What was on hand, and what it was worth, on a given date (FR-97).
   *
   * ── Why this is derived from movements and not from the columns ───────
   *
   * `quantityRemaining` and `costRemaining` describe RIGHT NOW. They are
   * updated in place as stock is sold, so they cannot answer "what did I
   * hold in March" — by April the March figure has been overwritten.
   *
   * So this re-derives both from rows that are never updated:
   *
   *     quantity = Σ quantityIn  (layers acquired on or before the date)
   *              − Σ quantityConsumed (consumptions whose MOVEMENT is dated
   *                on or before it)
   *     value    = Σ totalCost   − Σ consumption totalCost, the same way
   *
   * Dated by the MOVEMENT rather than by when the row was written, so a
   * sale entered late still belongs to the day it happened.
   *
   * The by-product matters as much as the report: asked for today, this
   * must equal the sum of `costRemaining`, and those two derivations share
   * nothing. That is one of the three legs INV-11 compares.
   */
  valuationAsOf(asOf: Date, productId?: string): Promise<LayerValuationRow[]>;
}

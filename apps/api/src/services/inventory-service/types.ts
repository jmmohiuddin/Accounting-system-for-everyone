import type {
  CostingMethod,
  InventoryLayer,
  InventoryMovement,
  InventorySystem,
  LayerConsumption,
  Prisma,
  Product,
  ProductCategory,
  ProductType,
  StockCount,
} from '@prisma/client';
import type { StockCountWithLines } from '../../repositories/stock-count-repository/types.js';
import type { CogsWorksheet } from './worksheet.js';

export type { CogsWorksheet, WorksheetTerm } from './worksheet.js';

// ── Products (FR-90) ─────────────────────────────────────────────────────

export interface CreateProductInput {
  sku: string;
  name: string;
  productType: ProductType;
  unitOfMeasure?: string;
  salePrice?: string | null;
  purchasePrice?: string | null;
  categoryId?: string | null;
  /** Overrides the business default (FR-92). Omit to follow it. */
  costingMethod?: CostingMethod | null;
  reorderLevel?: string | null;
  isSerialized?: boolean;
  createdByFounderId: string;
}

export interface UpdateProductInput {
  name?: string;
  unitOfMeasure?: string;
  salePrice?: string | null;
  purchasePrice?: string | null;
  categoryId?: string | null;
  reorderLevel?: string | null;
}

export interface ChangeCostingMethodInput {
  productId: string;
  /** Null returns the product to the business default. */
  costingMethod: CostingMethod | null;
  /** FR-99: never silent. The founder says why, and the sentence is kept. */
  reason: string;
  changedByFounderId: string;
}

export interface CostingMethodChangeResult {
  product: Product;
  previousMethod: CostingMethod | null;
  newMethod: CostingMethod | null;
  /** The effective method after the change, with the business default
   * already applied — the answer to "what will my next sale cost at". */
  effectiveMethod: CostingMethod;
  /** IE-12's caution, when the new method carries one. */
  caution: string | null;
}

// ── Recording (FR-94, FR-95) ─────────────────────────────────────────────

export interface RecordPurchaseInput {
  productId: string;
  purchaseDate: Date;
  quantity: string;
  /** What was paid for the goods themselves, in total — not per unit. Money
   * is the fact; the unit cost is derived from it. */
  totalCost: string;
  /** Delivery charges, which are part of what the stock COST (AC-097).
   * Perpetual adds them into the layer; periodic charges them to Freight-In
   * as its own term of the worksheet (AC-141). */
  freightCost?: string;
  /** Where the money came from. See `InventoryService.recordPurchase` for
   * why buying stock on credit is not offered here. */
  moneyAccountId: string;
  /** SPECIFIC only, and one per unit: a serialized purchase of three units
   * carries three serials and becomes three layers. */
  serialNumbers?: string[];
  note?: string;
  createdByFounderId: string;
}

export interface RecordPurchaseReturnInput {
  productId: string;
  returnDate: Date;
  quantity: string;
  /** What the supplier refunded. Perpetual takes the goods out of stock at
   * what they COST (which may differ from the refund); periodic records the
   * refund against Purchase Returns. */
  refundAmount: string;
  moneyAccountId: string;
  note?: string;
  createdByFounderId: string;
}

export interface RecordSaleInput {
  productId: string;
  saleDate: Date;
  quantity: string;
  /** What the customer paid, in total. */
  salePrice: string;
  moneyAccountId: string;
  /** SPECIFIC only: which units, by serial number. */
  serialNumbers?: string[];
  note?: string;
  createdByFounderId: string;
}

export interface RecordOpeningStockInput {
  productId: string;
  asOf: Date;
  quantity: string;
  totalCost: string;
  serialNumbers?: string[];
  createdByFounderId: string;
}

/** One line of "which purchase did this cost come from" (TR-INV-01), ready
 * to display. */
export interface ConsumptionDetail {
  layerId: string;
  acquiredAt: Date;
  quantityConsumed: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  totalCost: Prisma.Decimal;
  serialNumber: string | null;
}

export interface RecordedMovement {
  movement: InventoryMovement;
  /** The layer a purchase created, or null for a movement that consumed. */
  layer: InventoryLayer | null;
  consumptions: ConsumptionDetail[];
  /** What the stock that left cost — the figure charged to cost of goods
   * sold, or null in periodic mode, where nothing is costed at the time. */
  cost: Prisma.Decimal | null;
  /** Sale price less cost, for the FR-32 confirmation ("you made ৳4,300 on
   * this sale"). Null when there is no sale price or no cost. */
  grossProfit: Prisma.Decimal | null;
  quantityOnHandAfter: Prisma.Decimal;
  /** Every entry this one action produced, newest last. Two for a perpetual
   * sale (AC-051), one otherwise. */
  entryIds: string[];
}

// ── Valuation (FR-97) and low stock (FR-98) ──────────────────────────────

export interface ProductValuation {
  product: Product;
  quantity: Prisma.Decimal;
  value: Prisma.Decimal;
  /** Value ÷ quantity, at 6dp — shown, never stored, and null when there is
   * nothing on hand to average. */
  averageUnitCost: Prisma.Decimal | null;
  effectiveMethod: CostingMethod;
  /** FR-97's "with layer detail". Empty in periodic mode, which has no
   * layers — and the report says so rather than showing an empty table
   * that looks like a bug. */
  layers: InventoryLayer[];
}

export interface StockValuationReport {
  asOf: Date;
  inventorySystem: InventorySystem;
  products: ProductValuation[];
  totalValue: Prisma.Decimal;
  /** Present in periodic mode: the honest statement that a figure between
   * counts is not knowable (AC-139). */
  limitation: string | null;
}

export interface LowStockItem {
  product: Product;
  quantityOnHand: Prisma.Decimal;
  reorderLevel: Prisma.Decimal;
  shortfall: Prisma.Decimal;
}

// ── The method-comparison preview (FR-93) ────────────────────────────────

export interface MethodComparisonRow {
  method: CostingMethod;
  label: string;
  /** What a sale of the asked-for quantity would cost under this method. */
  costOfGoodsSold: Prisma.Decimal;
  /** What would be left on the shelf, valued. */
  endingInventory: Prisma.Decimal;
  /** IE-12's caution, when the method carries one. */
  caution: string | null;
  /** Null when the method cannot be applied to these facts — specific
   * identification on a product with no serial numbers, for instance. Never
   * silently omitted from the comparison: a method missing from a
   * side-by-side reads as an endorsement of the others. */
  unavailableReason: string | null;
}

export interface MethodComparison {
  productId: string;
  quantitySold: Prisma.Decimal;
  quantityAvailable: Prisma.Decimal;
  costOfGoodsAvailableForSale: Prisma.Decimal;
  rows: MethodComparisonRow[];
}

// ── Stock counts (FR-96) ─────────────────────────────────────────────────

export interface StartStockCountInput {
  countDate: Date;
  notes?: string;
  createdByFounderId: string;
}

export interface StockCountLineInput {
  productId: string;
  countedQuantity: string;
}

export interface SaveStockCountInput {
  stockCountId: string;
  lines: StockCountLineInput[];
}

export interface CompleteStockCountInput {
  stockCountId: string;
  completedByFounderId: string;
}

export interface StockCountResult {
  count: StockCountWithLines;
  /** The value of what went missing, positive when stock is SHORT. */
  shrinkageValue: Prisma.Decimal;
  /** The value of stock found that the books did not know about. */
  overageValue: Prisma.Decimal;
  entryId: string | null;
  /** AC-143's honest note, and it differs by system: perpetual can measure
   * this loss, periodic structurally cannot. */
  note: string;
}

// ── The periodic worksheet (FR-101, M11) ─────────────────────────────────

export interface RecordPeriodicCogsInput {
  periodStart: Date;
  periodEnd: Date;
  /** The completed count that establishes ending inventory. Required —
   * COGS is the BALANCING figure of the entry, so an uncounted ending
   * inventory would put a guess straight into profit. */
  stockCountId: string;
  createdByFounderId: string;
}

export interface RecordedPeriodicCogs {
  worksheet: CogsWorksheet;
  entryId: string;
}

/**
 * The Inventory Engine (M10) and the Cost of Goods Sold Engine (M11).
 *
 * TRD §5.4's five entry points are all here — `recordPurchase`,
 * `recordSale`, `computePeriodicCogs`, `recordCount` (as
 * `completeStockCount`) and `getValuation` — alongside the catalogue and
 * the two things FR-93 and FR-99 ask for that no engine call implies:
 * showing a founder what the methods would do BEFORE they choose, and
 * making a change of method an event rather than an edit.
 */
export interface InventoryService {
  // Catalogue
  createProduct(input: CreateProductInput): Promise<Product>;
  updateProduct(id: string, input: UpdateProductInput): Promise<Product>;
  getProduct(id: string): Promise<Product>;
  listProducts(filter?: {
    includeArchived?: boolean;
    productType?: ProductType;
    categoryId?: string;
    search?: string;
  }): Promise<Product[]>;
  archiveProduct(id: string): Promise<Product>;
  createCategory(input: { name: string; description?: string }): Promise<ProductCategory>;
  listCategories(includeArchived?: boolean): Promise<ProductCategory[]>;

  /** FR-92 — the method this product's next sale will actually use, with
   * the business default already applied. */
  effectiveCostingMethod(product: Product): Promise<CostingMethod>;
  /** FR-99 — a controlled, logged, explained change, never silent. */
  changeCostingMethod(input: ChangeCostingMethodInput): Promise<CostingMethodChangeResult>;

  // Recording
  recordPurchase(input: RecordPurchaseInput): Promise<RecordedMovement>;
  recordPurchaseReturn(input: RecordPurchaseReturnInput): Promise<RecordedMovement>;
  recordSale(input: RecordSaleInput): Promise<RecordedMovement>;
  recordOpeningStock(input: RecordOpeningStockInput): Promise<RecordedMovement>;

  // Reading
  getValuation(asOf: Date): Promise<StockValuationReport>;
  getLowStock(): Promise<LowStockItem[]>;
  listMovements(filter?: { productId?: string; limit?: number }): Promise<InventoryMovement[]>;
  /** TR-INV-01 made visible: which layers a movement consumed, unit by
   * unit, so any cost figure can be explained. */
  explainMovement(movementId: string): Promise<{
    movement: InventoryMovement;
    consumptions: ConsumptionDetail[];
  }>;
  /** FR-93 — the same facts under every method, before the choice is made. */
  compareMethods(productId: string, quantitySold: string): Promise<MethodComparison>;

  // Stock counts
  startStockCount(input: StartStockCountInput): Promise<StockCount>;
  saveStockCount(input: SaveStockCountInput): Promise<StockCountWithLines>;
  completeStockCount(input: CompleteStockCountInput): Promise<StockCountResult>;
  getStockCount(id: string): Promise<StockCountWithLines>;
  listStockCounts(limit?: number): Promise<StockCount[]>;

  // Cost of goods sold (M11)
  computePeriodicCogs(
    periodStart: Date,
    periodEnd: Date,
    stockCountId?: string,
  ): Promise<CogsWorksheet>;
  recordPeriodicCogs(input: RecordPeriodicCogsInput): Promise<RecordedPeriodicCogs>;
}

export type { InventoryLayer, LayerConsumption, StockCountWithLines };

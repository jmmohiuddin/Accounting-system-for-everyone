import type {
  CostingMethod,
  InventoryMovement,
  InventoryMovementType,
  InventorySystem,
  LayerConsumption,
  Prisma,
} from '@prisma/client';

export interface CreateInventoryMovementData {
  id: string;
  productId: string;
  movementDate: Date;
  movementType: InventoryMovementType;
  /** SIGNED — positive brings stock in, negative takes it out. */
  quantity: Prisma.Decimal | string;
  unitCost?: Prisma.Decimal | string | null;
  totalCost?: Prisma.Decimal | string | null;
  costingMethod?: CostingMethod | null;
  inventorySystem: InventorySystem;
  journalEntryId?: string | null;
  revenueJournalEntryId?: string | null;
  sourceType: string;
  sourceId: string;
  note?: string | null;
  createdByFounderId: string;
}

export interface CreateLayerConsumptionData {
  id: string;
  inventoryMovementId: string;
  inventoryLayerId: string;
  quantityConsumed: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  totalCost: Prisma.Decimal;
}

export interface MovementListFilter {
  productId?: string;
  movementType?: InventoryMovementType;
  from?: Date;
  to?: Date;
  limit?: number;
}

/**
 * Persistence for the stock history (TRD §4.9) and its cost decomposition
 * (TR-INV-01).
 *
 * `LayerConsumption` lives here rather than in its own repository because a
 * consumption is never written without the movement it belongs to, never
 * read without it, and never meaningful without it. Splitting them would
 * create an interface whose only correct use is in lock-step with another.
 */
export interface InventoryMovementRepository {
  create(data: CreateInventoryMovementData): Promise<InventoryMovement>;

  /** Written in the SAME transaction as the movement and the entry. A
   * movement whose consumptions were lost is a cost of goods sold figure
   * nobody can explain, which is the exact failure TR-INV-01 exists to
   * prevent. */
  createConsumptions(rows: CreateLayerConsumptionData[]): Promise<void>;

  findById(id: string): Promise<InventoryMovement | null>;
  findMany(filter?: MovementListFilter): Promise<InventoryMovement[]>;
  findConsumptions(movementId: string): Promise<LayerConsumption[]>;

  /** Links a movement to the entries it produced, once they exist. Two
   * columns because a perpetual sale genuinely produces two entries
   * (AC-051, TR-TXN-04). */
  linkJournalEntries(
    id: string,
    data: { journalEntryId?: string; revenueJournalEntryId?: string },
  ): Promise<InventoryMovement>;
}

/**
 * ── Where the periodic worksheet's four terms come from, and why not here ──
 *
 * Purchases, purchase returns, purchase discounts and freight-in are read
 * from the LEDGER, through `BalanceEngine.getAccountMovementForPeriod` —
 * not from a query in this file. Two reasons, and the second is the one
 * that matters:
 *
 *   1. That method already exists and is the one the Profit & Loss report
 *      uses. A second period-movement query would be a second answer to the
 *      same question (Development Specification: never duplicate financial
 *      logic).
 *   2. The periodic system's defining property is that it does not track
 *      goods — it tracks what was SPENT on goods. A business records
 *      purchases through bills, through an imported bank statement and
 *      through this module, and only the accounts see all three. Reading
 *      the movement records would silently omit whatever was never entered
 *      as a movement, and the worksheet would balance perfectly while being
 *      wrong.
 */

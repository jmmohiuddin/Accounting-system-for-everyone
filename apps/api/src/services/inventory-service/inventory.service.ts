import {
  Prisma,
  type CostingMethod,
  type InventoryLayer,
  type InventoryMovement,
  type Product,
  type ProductCategory,
  type StockCount,
} from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { productRepository } from '../../repositories/product-repository/product.repository.js';
import type { ProductRepository } from '../../repositories/product-repository/types.js';
import { inventoryLayerRepository } from '../../repositories/inventory-layer-repository/inventory-layer.repository.js';
import type { InventoryLayerRepository } from '../../repositories/inventory-layer-repository/types.js';
import { inventoryMovementRepository } from '../../repositories/inventory-movement-repository/inventory-movement.repository.js';
import type {
  CreateLayerConsumptionData,
  InventoryMovementRepository,
} from '../../repositories/inventory-movement-repository/types.js';
import { stockCountRepository } from '../../repositories/stock-count-repository/stock-count.repository.js';
import type {
  StockCountRepository,
  StockCountWithLines,
} from '../../repositories/stock-count-repository/types.js';
import { inventoryUnitOfWork } from '../../repositories/inventory-unit-of-work/inventory-unit-of-work.js';
import type {
  InventoryUnitOfWork,
  InventoryWriteContext,
} from '../../repositories/inventory-unit-of-work/types.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import {
  journalPostingService,
  rethrowKnownOrMapDatabaseError,
} from '../journal-posting/journal-posting.service.js';
import type {
  JournalEntryWithLines,
  JournalLineInput,
  JournalPostingService,
} from '../journal-posting/types.js';
import { accountResolver } from '../account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../account-resolver/types.js';
import { balanceEngine } from '../balance-engine/balance-engine.service.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import { auditTrailService } from '../audit-trail-service/audit-trail.service.js';
import type { AuditTrailService } from '../audit-trail-service/types.js';
import { policyService } from '../policy-service/policy.service.js';
import type { PolicyService } from '../policy-service/types.js';
import { resolveMoneyLocation } from '../shared/resolve-money-location.js';
import {
  COSTING_METHOD_DESCRIPTION,
  costingMethodCaution,
  planConsumption,
  quantityOnHand,
  rebaseToMovingAverage,
  unitCostOf,
  valueOfLayers,
  type CostLayerInput,
  type PlannedConsumption,
} from './costing.js';
import {
  buildCogsWorksheet,
  periodicClosingEntryLines,
  SHRINKAGE_NOTE,
  type CogsWorksheet,
} from './worksheet.js';
import type {
  ChangeCostingMethodInput,
  CompleteStockCountInput,
  ConsumptionDetail,
  CostingMethodChangeResult,
  CreateProductInput,
  InventoryService,
  LowStockItem,
  MethodComparison,
  MethodComparisonRow,
  ProductValuation,
  RecordOpeningStockInput,
  RecordPeriodicCogsInput,
  RecordPurchaseInput,
  RecordPurchaseReturnInput,
  RecordSaleInput,
  RecordedMovement,
  RecordedPeriodicCogs,
  SaveStockCountInput,
  StartStockCountInput,
  StockCountResult,
  StockValuationReport,
  UpdateProductInput,
} from './types.js';

const { Decimal } = Prisma;
const ZERO = new Decimal(0);

/**
 * The provenance stamp every entry this engine produces carries, alongside
 * the movement's own id (FR-46).
 *
 * ── Why the stamp is load-bearing here, exactly as it is for assets ────
 *
 * `1350 Inventory` and `5000 Cost of Goods Sold` are SHARED accounts across
 * every product a business sells, so neither balance says anything about
 * any one product. The per-product dimension the ledger carries is the
 * entry's own origin stamp — and INV-11 and INV-12 both read it. An entry
 * written without it would leave those checks measuring a different number
 * from the one the Balance Sheet shows, which is the one number that
 * matters.
 *
 * It is also TR-TXN-04's linkage: a perpetual sale's TWO entries (revenue,
 * then cost) share this exact pair, so they are findable as one event and
 * reversible together.
 */
export const INVENTORY_SOURCE_TYPE = 'INVENTORY_MOVEMENT';

/** Layers a purchase creates carry the same pair, so a layer can always be
 * traced back to the movement that brought it in. */
const LAYER_SOURCE_TYPE = INVENTORY_SOURCE_TYPE;

export class InventoryServiceImpl implements InventoryService {
  constructor(
    private readonly products: ProductRepository = productRepository,
    private readonly layers: InventoryLayerRepository = inventoryLayerRepository,
    private readonly movements: InventoryMovementRepository = inventoryMovementRepository,
    private readonly counts: StockCountRepository = stockCountRepository,
    private readonly uow: InventoryUnitOfWork = inventoryUnitOfWork,
    private readonly journalPosting: JournalPostingService = journalPostingService,
    private readonly resolver: AccountResolver = accountResolver,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly policies: PolicyService = policyService,
    private readonly balances: BalanceEngine = balanceEngine,
    private readonly events: EventPublisher = eventBus,
    /** FR-99's record of a costing-method change. Appended last, following
     * this codebase's append-only constructor convention. */
    private readonly audit: AuditTrailService = auditTrailService,
  ) {}

  // ══════════════════════════════════════════════════════════════════════
  //  Catalogue (FR-90)
  // ══════════════════════════════════════════════════════════════════════

  /**
   * ── Why the three accounts are resolved HERE and pinned ───────────────
   *
   * Identical reasoning to `Asset`'s three and `Loan`'s three, and it is
   * the reason INVENTORY and COST_OF_GOODS_SOLD are REQUIRED rather than
   * lazily resolved: R-11 forbids ever knowing an account CODE, but it does
   * not require re-resolving on every one of a year's sales — and
   * re-resolving would let re-binding a role tomorrow retroactively move
   * where this product's already-recorded history is understood to sit.
   *
   * A SERVICE or NON_STOCK product gets no inventory account, because it
   * holds no stock. That is not a default; it is the fact that decides
   * whether the product can have layers at all.
   */
  async createProduct(input: CreateProductInput): Promise<Product> {
    const sku = input.sku.trim();
    if (sku.length === 0) throw new ValidationError('A product needs a code of its own');
    const existing = await this.products.findBySku(sku);
    if (existing) {
      throw new ValidationError(`Another product already uses the code ${sku}`);
    }
    if (input.costingMethod === 'SPECIFIC' && input.isSerialized !== true) {
      // FR-92 confines specific identification to serialized items, and the
      // reason is not policy: without a serial there is nothing to identify,
      // so the method has no way to choose a unit.
      throw new ValidationError(
        'Costing each item at its own cost only works when every item has a number of its own. ' +
          'Turn on item numbers for this product, or choose another way of costing it.',
      );
    }

    const isStock = input.productType === 'STOCK';
    const [income, expense, inventory] = await Promise.all([
      this.resolver.resolve('SALES_REVENUE'),
      this.resolver.resolve(isStock ? 'COST_OF_GOODS_SOLD' : 'OFFICE_EXPENSE'),
      isStock ? this.resolver.resolve('INVENTORY') : Promise.resolve(null),
    ]);

    // ── The costing method is PINNED here, and that is what makes the
    //    business default safe to have at all ──────────────────────────
    //
    // A stock product never leaves this method with a null costing method:
    // if the founder did not name one, the business default is read NOW and
    // written onto the row. So no existing product ever reads that setting
    // again, and changing it tomorrow cannot restate anything — not a
    // closed period, not an open one, not a single recorded sale. It
    // changes what the NEXT new product starts life with, and nothing else.
    //
    // The alternative — leaving it null and resolving the setting at every
    // sale — is the shape of defect this codebase keeps finding: a stored
    // figure that quietly changes meaning because a setting elsewhere
    // moved. A costing method is not a display preference. On one set of
    // physical facts it is the difference between 2,200.00 and 2,600.00 of
    // reported cost, and therefore of reported profit (AC-147).
    const costingMethod = isStock
      ? (input.costingMethod ?? (await this.policies.getDefaultCostingMethod()))
      : (input.costingMethod ?? null);

    return this.products.create({
      id: generateId(),
      sku,
      name: input.name,
      productType: input.productType,
      unitOfMeasure: input.unitOfMeasure?.trim() || 'piece',
      salePrice: input.salePrice ?? null,
      purchasePrice: input.purchasePrice ?? null,
      categoryId: input.categoryId ?? null,
      incomeAccountId: income.id,
      expenseAccountId: expense.id,
      inventoryAccountId: inventory?.id ?? null,
      costingMethod,
      reorderLevel: input.reorderLevel ?? null,
      isSerialized: input.isSerialized ?? false,
      createdByFounderId: input.createdByFounderId,
    });
  }

  async updateProduct(id: string, input: UpdateProductInput): Promise<Product> {
    await this.requireProduct(id);
    return this.products.update(id, input);
  }

  async getProduct(id: string): Promise<Product> {
    return this.requireProduct(id);
  }

  async listProducts(filter = {}): Promise<Product[]> {
    return this.products.findMany(filter);
  }

  async archiveProduct(id: string): Promise<Product> {
    const product = await this.requireProduct(id);
    // Archiving a product that still holds stock would hide an asset the
    // Balance Sheet still carries — the layers do not disappear with the
    // catalogue entry, and INV-11 would go on counting them.
    const onHand = quantityOnHand(await this.layers.findOpenLayers(product.id));
    if (onHand.greaterThan(ZERO)) {
      throw new ValidationError(
        `There are still ${onHand.toString()} of these on the shelf. Sell them, or write them off ` +
          'with a stock count, before putting this item away.',
      );
    }
    return this.products.archive(id);
  }

  async createCategory(input: { name: string; description?: string }): Promise<ProductCategory> {
    return this.products.createCategory({
      id: generateId(),
      name: input.name.trim(),
      description: input.description ?? null,
    });
  }

  async listCategories(includeArchived = false): Promise<ProductCategory[]> {
    return this.products.findCategories(includeArchived);
  }

  // ══════════════════════════════════════════════════════════════════════
  //  The costing method (FR-92, FR-99)
  // ══════════════════════════════════════════════════════════════════════

  async effectiveCostingMethod(product: Product): Promise<CostingMethod> {
    // The product's own always wins; the business default is what a product
    // that has not been given one follows. Read at the moment of a movement
    // and then STAMPED onto that movement, so this call is never the source
    // of truth for anything already recorded.
    return product.costingMethod ?? (await this.policies.getDefaultCostingMethod());
  }

  /**
   * FR-99: "A costing-method change is a controlled, logged, explained
   * event, never silent." IE-11 adds: "Method changes are logged, explained,
   * and blocked inside closed periods."
   *
   * ── What "blocked inside closed periods" is enforced as ───────────────
   *
   * Not "the change is dated inside a closed period" — a settings change has
   * no date. The rule that actually protects a closed period is that the
   * change must not restate anything already recorded, and this build gets
   * that for free from a decision made in the schema: every movement STAMPS
   * the method that costed it. A sale recorded in March under FIFO carries
   * FIFO forever, whatever the product is switched to in April.
   *
   * So what is left to guard is the LAYERS, which are shared state rather
   * than stamped history. Switching to or from weighted average rewrites
   * them (see `rebaseToMovingAverage`), and switching between FIFO and LIFO
   * changes which of the existing layers the next sale will take. Neither
   * touches a closed period's entries — but both change what the CURRENT
   * stock is worth, so the change is refused while stock is on the shelf
   * and the founder is told to empty it or count it first. That is the
   * strictest reading, and it is the one that cannot produce a Balance
   * Sheet that changes because a setting did.
   */
  async changeCostingMethod(input: ChangeCostingMethodInput): Promise<CostingMethodChangeResult> {
    const product = await this.requireProduct(input.productId);
    const reason = input.reason.trim();
    if (reason.length === 0) {
      throw new ValidationError(
        'Changing how this item is costed changes what your stock is worth and what your sales ' +
          'cost you. Say why, so the change can be explained later.',
      );
    }
    if (input.costingMethod === 'SPECIFIC' && !product.isSerialized) {
      throw new ValidationError(
        'Costing each item at its own cost only works when every item has a number of its own.',
      );
    }

    const previousMethod = product.costingMethod;
    const effectiveBefore = await this.effectiveCostingMethod(product);
    const effectiveAfter = input.costingMethod ?? (await this.policies.getDefaultCostingMethod());

    if (effectiveBefore !== effectiveAfter) {
      const onHand = quantityOnHand(await this.layers.findOpenLayers(product.id));
      if (onHand.greaterThan(ZERO)) {
        throw new ValidationError(
          `There are still ${onHand.toString()} of these on the shelf, and changing this now would ` +
            'change what they are worth. Sell them, or count them, and change it when the shelf ' +
            'is clear.',
        );
      }
    }

    const updated = await this.products.setCostingMethod(product.id, input.costingMethod);

    // ── FR-99's "logged", and why it is the AUDIT TRAIL and not the bus ──
    //
    // The event bus drives cache invalidation and the timeline; the audit
    // trail is the hash-chained, immutable record of things that must be
    // explainable months later. "Who changed how this item is costed, when,
    // and why" is squarely the second, and only the second survives a
    // process restart. Written directly rather than through the audit-chain
    // subscriber because there is no domain event behind it — this is a
    // deliberate settings change, not a posting.
    //
    // NOT best-effort, unlike the post-commit publishers elsewhere in this
    // file: FR-99 says the change is never silent, so a change whose record
    // cannot be written must fail rather than happen unrecorded.
    await this.audit.record({
      eventType: 'inventory.costing-method-changed',
      entityType: 'product',
      entityId: product.id,
      founderId: input.changedByFounderId,
      payload: {
        sku: product.sku,
        previousMethod: previousMethod ?? null,
        newMethod: input.costingMethod ?? null,
        effectiveMethod: effectiveAfter,
        reason,
      },
      occurredAt: new Date().toISOString(),
      requestId: null,
      correlationId: null,
    });

    return {
      product: updated,
      previousMethod,
      newMethod: input.costingMethod ?? null,
      effectiveMethod: effectiveAfter,
      caution: costingMethodCaution(effectiveAfter),
    };
  }

  // ══════════════════════════════════════════════════════════════════════
  //  Buying stock (FR-94, Document 1 §3.4)
  // ══════════════════════════════════════════════════════════════════════

  /**
   * ── Perpetual and periodic produce DIFFERENT ENTRIES ──────────────────
   *
   *   Perpetual   Dr Inventory (goods + delivery, AC-097)   Cr money
   *   Periodic    Dr Purchases (goods)                      Cr money
   *               Dr Freight-In (delivery)
   *
   * and only the perpetual path creates a cost layer. That is the whole
   * difference between the two systems, in six lines: one puts the cost
   * into an ASSET and knows what it holds; the other puts it into a
   * temporary EXPENSE account and finds out at the next count.
   *
   * ── What buying stock is NOT, and the confirmation says so ────────────
   *
   * Not an expense. PRD §24 singles this out as "the misunderstanding this
   * transaction most often causes", and it is why the perpetual entry has
   * no expense line at all: the money turned into goods, and it stays an
   * asset until those goods are sold.
   *
   * ── DELIBERATELY NOT BUILT: buying stock on credit ────────────────────
   *
   * Document 1 §3.4 lists "I bought stock (on credit) → Dr Inventory, Cr
   * Accounts Payable", and this method requires a money account instead.
   *
   * The reason is ownership, not effort. Accounts Payable belongs to the
   * Vendor Due engine: what a business owes is derived from BILLS, and the
   * aging report, the due dates and the payment allocations all read those
   * rows. Crediting the payables account from here would create a balance
   * with no bill behind it — the control account and the aging report would
   * disagree from that moment on, permanently, and the aging report is what
   * a founder actually looks at. The correct home for a credit purchase is
   * a bill whose line names a product (TRD §4.8 already specifies
   * `BillLine` carrying `productId`), and that is a change to the bill path,
   * in the same commit as the inventory hook it needs.
   */
  async recordPurchase(input: RecordPurchaseInput): Promise<RecordedMovement> {
    const product = await this.requireStockProduct(input.productId);
    const quantity = this.requirePositiveQuantity(input.quantity, 'how many you bought');
    const goodsCost = this.requireAmount(input.totalCost, 'what you paid');
    const freight = input.freightCost ? this.requireAmount(input.freightCost, 'delivery') : ZERO;
    const system = await this.policies.getInventorySystem();
    const method = await this.effectiveCostingMethod(product);

    if (method === 'SPECIFIC') {
      const serials = input.serialNumbers ?? [];
      if (!new Decimal(serials.length).equals(quantity)) {
        throw new ValidationError(
          `This item is tracked one by one, so ${quantity.toString()} of them need ` +
            `${quantity.toString()} item numbers. You gave ${serials.length}.`,
        );
      }
    }

    const money = await resolveMoneyLocation(
      this.moneyAccounts,
      this.resolver,
      input.moneyAccountId,
    );
    const movementId = generateId();

    const result = await this.runWrite(async (ctx) => {
      const lines: JournalLineInput[] = [];
      let layerCost = goodsCost;

      if (system === 'PERPETUAL') {
        // AC-097: delivery is part of what the stock COST, so it goes into
        // the same asset, and every unit carries its share.
        layerCost = goodsCost.plus(freight);
        lines.push({ accountId: product.inventoryAccountId as string, debit: layerCost });
      } else {
        const [purchases, freightIn] = await Promise.all([
          this.resolver.resolve('PURCHASES'),
          freight.isZero() ? Promise.resolve(null) : this.resolver.resolve('FREIGHT_IN'),
        ]);
        lines.push({ accountId: purchases.id, debit: goodsCost });
        if (freightIn) lines.push({ accountId: freightIn.id, debit: freight });
      }

      lines.push({
        accountId: money.moneyGLAccount.id,
        credit: goodsCost.plus(freight),
        moneyAccountId: money.moneyAccount.id,
      });

      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: 'EXPENSE',
        entryDate: input.purchaseDate,
        createdByFounderId: input.createdByFounderId,
        reason: `Stock bought: ${product.sku} ${product.name}`,
        sourceType: INVENTORY_SOURCE_TYPE,
        sourceId: movementId,
        lines,
      });

      await ctx.inventoryMovementRepository.create({
        id: movementId,
        productId: product.id,
        movementDate: input.purchaseDate,
        movementType: 'PURCHASE',
        quantity,
        unitCost: unitCostOf(layerCost, quantity),
        totalCost: layerCost,
        costingMethod: method,
        inventorySystem: system,
        journalEntryId: entry.id,
        sourceType: INVENTORY_SOURCE_TYPE,
        sourceId: movementId,
        note: input.note ?? null,
        createdByFounderId: input.createdByFounderId,
      });

      let layer: InventoryLayer | null = null;
      let consumptions: PlannedConsumption[] = [];

      if (system === 'PERPETUAL') {
        const created = await this.createLayersForPurchase(ctx, {
          product,
          movementId,
          acquiredAt: input.purchaseDate,
          quantity,
          totalCost: layerCost,
          method,
          serialNumbers: input.serialNumbers,
        });
        layer = created.layer;
        consumptions = created.foldedIn;
      }

      return { entry, layer, consumptions };
    });

    this.publishPosted(result.entry, input.createdByFounderId);

    return {
      movement: (await this.movements.findById(movementId)) as InventoryMovement,
      layer: result.layer,
      // A purchase's consumptions are the layers a moving-average rebase
      // folded in — never a cost of goods sold. See `createLayersForPurchase`.
      consumptions: await this.detailConsumptions(movementId),
      cost: null,
      grossProfit: null,
      quantityOnHandAfter: quantityOnHand(await this.layers.findOpenLayers(product.id)),
      entryIds: [result.entry.id],
    };
  }

  /**
   * Goods going back to the supplier (Document 1 §3.4).
   *
   *   Perpetual   Dr money   Cr Inventory      (at what the goods COST)
   *   Periodic    Dr money   Cr Purchase Returns (at what was REFUNDED)
   *
   * The perpetual line is the one worth pausing on: the refund and the cost
   * are two different numbers, and the entry uses the COST. Stock leaving
   * the shelf must reduce the asset by what that stock was carried at, or
   * the Balance Sheet and the layers disagree — and any difference between
   * refund and cost is a real gain or loss, not something to bury in
   * Inventory. Where they differ, this refuses rather than guessing, because
   * "the supplier refunded less than we paid" is a negotiation the books
   * should record deliberately.
   */
  async recordPurchaseReturn(input: RecordPurchaseReturnInput): Promise<RecordedMovement> {
    const product = await this.requireStockProduct(input.productId);
    const quantity = this.requirePositiveQuantity(input.quantity, 'how many you sent back');
    const refund = this.requireAmount(input.refundAmount, 'the refund');
    const system = await this.policies.getInventorySystem();
    const method = await this.effectiveCostingMethod(product);
    const money = await resolveMoneyLocation(
      this.moneyAccounts,
      this.resolver,
      input.moneyAccountId,
    );
    const movementId = generateId();

    const result = await this.runWrite(async (ctx) => {
      let consumptions: PlannedConsumption[] = [];
      let cost = refund;
      const lines: JournalLineInput[] = [
        {
          accountId: money.moneyGLAccount.id,
          debit: refund,
          moneyAccountId: money.moneyAccount.id,
        },
      ];

      if (system === 'PERPETUAL') {
        const plan = await this.planAndApply(ctx, {
          product,
          movementId,
          method,
          quantity,
          serialNumbers: undefined,
          shortfallMessage: 'send back',
        });
        consumptions = plan.consumptions;
        cost = plan.totalCost;
        if (!cost.equals(refund)) {
          throw new ValidationError(
            `These ${quantity.toString()} cost you ${cost.toFixed(2)} and the refund is ` +
              `${refund.toFixed(2)}. Record the refund for what they cost, and handle the ` +
              'difference separately, so your stock value stays right.',
          );
        }
        lines.push({ accountId: product.inventoryAccountId as string, credit: cost });
      } else {
        const purchaseReturns = await this.resolver.resolve('PURCHASE_RETURNS');
        lines.push({ accountId: purchaseReturns.id, credit: refund });
      }

      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: 'EXPENSE',
        entryDate: input.returnDate,
        createdByFounderId: input.createdByFounderId,
        reason: `Stock sent back: ${product.sku} ${product.name}`,
        sourceType: INVENTORY_SOURCE_TYPE,
        sourceId: movementId,
        lines,
      });

      await ctx.inventoryMovementRepository.create({
        id: movementId,
        productId: product.id,
        movementDate: input.returnDate,
        movementType: 'RETURN_OUT',
        quantity: quantity.negated(),
        unitCost: unitCostOf(cost, quantity),
        totalCost: cost,
        costingMethod: method,
        inventorySystem: system,
        journalEntryId: entry.id,
        sourceType: INVENTORY_SOURCE_TYPE,
        sourceId: movementId,
        note: input.note ?? null,
        createdByFounderId: input.createdByFounderId,
      });

      if (consumptions.length > 0) {
        await ctx.inventoryMovementRepository.createConsumptions(
          this.consumptionRows(movementId, consumptions),
        );
      }

      return { entry, cost };
    });

    this.publishPosted(result.entry, input.createdByFounderId);

    return {
      movement: (await this.movements.findById(movementId)) as InventoryMovement,
      layer: null,
      consumptions: await this.detailConsumptions(movementId),
      cost: result.cost,
      grossProfit: null,
      quantityOnHandAfter: quantityOnHand(await this.layers.findOpenLayers(product.id)),
      entryIds: [result.entry.id],
    };
  }

  // ══════════════════════════════════════════════════════════════════════
  //  Selling stock (FR-95, FR-100, AC-051)
  // ══════════════════════════════════════════════════════════════════════

  /**
   * ── The two-entry sale ────────────────────────────────────────────────
   *
   * Perpetual mode produces exactly TWO entries for one event, and this is
   * where AC-051's point that one event can need two entries becomes
   * concrete:
   *
   *   1 of 2, the revenue   Dr money            Cr Sales Revenue
   *   2 of 2, the cost      Dr Cost of Goods    Cr Inventory
   *
   * They are separate entries rather than one four-line entry on purpose.
   * They answer different questions — what the customer paid, and what the
   * goods cost — and the second one is the one that can fail (there may not
   * be enough stock). Posting them in one transaction linked by a shared
   * `sourceType`/`sourceId` is TR-TXN-04's requirement, and it means a
   * reversal takes both or neither.
   *
   * Periodic mode produces ONE entry — the revenue. Nothing is costed at
   * the time, because in a periodic system nothing knows what the goods
   * cost until the shelves are counted (AC-139). The cost arrives at period
   * end, from the worksheet, as a single figure for everything sold.
   *
   * ── IE-09, and what is NOT built ──────────────────────────────────────
   *
   * Negative stock is blocked. IE-09 also asks for "an explicit override
   * that warns and logs", and that override is deliberately absent: a sale
   * beyond the layers has NO COST to charge, and the only ways to produce
   * one are to invent a unit cost or to write a negative layer that a later
   * purchase absorbs. The first puts a made-up number into cost of goods
   * sold and therefore into profit; the second is a real technique but it
   * needs its own design, its own INV-11 treatment and its own tests. Until
   * then the honest behaviour is to refuse, and say what to do instead.
   */
  async recordSale(input: RecordSaleInput): Promise<RecordedMovement> {
    const product = await this.requireStockProduct(input.productId);
    const quantity = this.requirePositiveQuantity(input.quantity, 'how many you sold');
    const salePrice = this.requireAmount(input.salePrice, 'the price');
    const system = await this.policies.getInventorySystem();
    const method = await this.effectiveCostingMethod(product);
    const money = await resolveMoneyLocation(
      this.moneyAccounts,
      this.resolver,
      input.moneyAccountId,
    );
    const movementId = generateId();

    const result = await this.runWrite(async (ctx) => {
      // Entry 1 of 2 (AC-051) — or the only entry, in periodic mode.
      const revenueEntry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: 'REVENUE',
        entryDate: input.saleDate,
        createdByFounderId: input.createdByFounderId,
        reason: `Sold: ${product.sku} ${product.name}`,
        sourceType: INVENTORY_SOURCE_TYPE,
        sourceId: movementId,
        lines: [
          {
            accountId: money.moneyGLAccount.id,
            debit: salePrice,
            moneyAccountId: money.moneyAccount.id,
          },
          { accountId: product.incomeAccountId, credit: salePrice },
        ],
      });

      let costEntry: JournalEntryWithLines | null = null;
      let consumptions: PlannedConsumption[] = [];
      let cost: Prisma.Decimal | null = null;

      if (system === 'PERPETUAL') {
        const plan = await this.planAndApply(ctx, {
          product,
          movementId,
          method,
          quantity,
          serialNumbers: input.serialNumbers,
          shortfallMessage: 'sell',
        });
        consumptions = plan.consumptions;
        cost = plan.totalCost;

        // A sale whose cost works out to exactly 0.00 posts no cost entry:
        // the gateway rejects an entry whose every line is zero (V-02), and
        // rightly so. Reachable for genuinely free stock — a sample, a
        // giveaway that was written down to nothing — so it is handled
        // rather than guarded against.
        if (!cost.isZero()) {
          // Entry 2 of 2 — the cost. Same source stamp, so the pair is one
          // event (TR-TXN-04).
          costEntry = await this.journalPosting.postWithinTransaction(ctx, {
            entryType: 'EXPENSE',
            entryDate: input.saleDate,
            createdByFounderId: input.createdByFounderId,
            reason: `What that sale cost: ${product.sku} ${product.name}`,
            sourceType: INVENTORY_SOURCE_TYPE,
            sourceId: movementId,
            lines: [
              { accountId: product.expenseAccountId, debit: cost },
              { accountId: product.inventoryAccountId as string, credit: cost },
            ],
          });
        }
      }

      await ctx.inventoryMovementRepository.create({
        id: movementId,
        productId: product.id,
        movementDate: input.saleDate,
        movementType: 'SALE',
        quantity: quantity.negated(),
        unitCost: cost === null ? null : unitCostOf(cost, quantity),
        totalCost: cost,
        // Stamped even in periodic mode: it is the method the period-end
        // worksheet will value the ending count at, and reading it back
        // later must not depend on the setting still being what it was.
        costingMethod: method,
        inventorySystem: system,
        journalEntryId: costEntry?.id ?? null,
        revenueJournalEntryId: revenueEntry.id,
        sourceType: INVENTORY_SOURCE_TYPE,
        sourceId: movementId,
        note: input.note ?? null,
        createdByFounderId: input.createdByFounderId,
      });

      if (consumptions.length > 0) {
        await ctx.inventoryMovementRepository.createConsumptions(
          this.consumptionRows(movementId, consumptions),
        );
      }

      return { revenueEntry, costEntry, cost };
    });

    this.publishPosted(result.revenueEntry, input.createdByFounderId);
    if (result.costEntry) this.publishPosted(result.costEntry, input.createdByFounderId);

    return {
      movement: (await this.movements.findById(movementId)) as InventoryMovement,
      layer: null,
      consumptions: await this.detailConsumptions(movementId),
      cost: result.cost,
      grossProfit: result.cost === null ? null : salePrice.minus(result.cost),
      quantityOnHandAfter: quantityOnHand(await this.layers.findOpenLayers(product.id)),
      entryIds: [result.revenueEntry.id, ...(result.costEntry ? [result.costEntry.id] : [])],
    };
  }

  /**
   * Stock that was already on the shelf the day the books started.
   *
   * The other side is the opening-balance suspense account — the same
   * account the opening-balance wizard uses, and for the same reason: the
   * stock is real and its counterpart is not any transaction this business
   * ever recorded, so it parks somewhere named until the opening balances
   * are squared off.
   *
   * Periodic mode has no layers to open, so this refuses there rather than
   * creating stock the system cannot value.
   */
  async recordOpeningStock(input: RecordOpeningStockInput): Promise<RecordedMovement> {
    const product = await this.requireStockProduct(input.productId);
    const quantity = this.requirePositiveQuantity(input.quantity, 'how many you had');
    const totalCost = this.requireAmount(input.totalCost, 'what they cost');
    const system = await this.policies.getInventorySystem();
    if (system !== 'PERPETUAL') {
      throw new ValidationError(
        'You are counting stock now and then rather than keeping a running count, so there is no ' +
          'opening figure to record. Take a count instead.',
      );
    }
    const method = await this.effectiveCostingMethod(product);
    const suspense = await this.resolver.resolve('OPENING_BALANCE_SUSPENSE');
    const movementId = generateId();

    const result = await this.runWrite(async (ctx) => {
      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: 'OPENING_BALANCE',
        entryDate: input.asOf,
        createdByFounderId: input.createdByFounderId,
        reason: `Stock on hand at the start: ${product.sku} ${product.name}`,
        sourceType: INVENTORY_SOURCE_TYPE,
        sourceId: movementId,
        lines: [
          { accountId: product.inventoryAccountId as string, debit: totalCost },
          { accountId: suspense.id, credit: totalCost },
        ],
      });

      await ctx.inventoryMovementRepository.create({
        id: movementId,
        productId: product.id,
        movementDate: input.asOf,
        movementType: 'OPENING',
        quantity,
        unitCost: unitCostOf(totalCost, quantity),
        totalCost,
        costingMethod: method,
        inventorySystem: system,
        journalEntryId: entry.id,
        sourceType: INVENTORY_SOURCE_TYPE,
        sourceId: movementId,
        createdByFounderId: input.createdByFounderId,
      });

      const created = await this.createLayersForPurchase(ctx, {
        product,
        movementId,
        acquiredAt: input.asOf,
        quantity,
        totalCost,
        method,
        serialNumbers: input.serialNumbers,
      });

      return { entry, layer: created.layer };
    });

    this.publishPosted(result.entry, input.createdByFounderId);

    return {
      movement: (await this.movements.findById(movementId)) as InventoryMovement,
      layer: result.layer,
      consumptions: await this.detailConsumptions(movementId),
      cost: null,
      grossProfit: null,
      quantityOnHandAfter: quantityOnHand(await this.layers.findOpenLayers(product.id)),
      entryIds: [result.entry.id],
    };
  }

  // ══════════════════════════════════════════════════════════════════════
  //  Reading (FR-97, FR-98, FR-93)
  // ══════════════════════════════════════════════════════════════════════

  async getValuation(asOf: Date): Promise<StockValuationReport> {
    const system = await this.policies.getInventorySystem();
    const products = await this.products.findStockProducts();
    const rows = await this.layers.valuationAsOf(asOf);
    const byProduct = new Map(rows.map((row) => [row.productId, row]));

    const valuations: ProductValuation[] = [];
    let totalValue = ZERO;

    for (const product of products) {
      const row = byProduct.get(product.id);
      const quantity = row?.quantity ?? ZERO;
      const value = row?.value ?? ZERO;
      totalValue = totalValue.plus(value);
      valuations.push({
        product,
        quantity,
        value,
        averageUnitCost: quantity.isZero() ? null : unitCostOf(value, quantity),
        effectiveMethod: await this.effectiveCostingMethod(product),
        layers: system === 'PERPETUAL' ? await this.layers.findAllLayers(product.id) : [],
      });
    }

    return {
      asOf,
      inventorySystem: system,
      products: valuations,
      totalValue,
      // IE-08 and AC-139, stated rather than implied. A periodic figure
      // between counts is not a measurement, and a report that showed one
      // without saying so would be claiming a precision it does not have.
      limitation:
        system === 'PERIODIC'
          ? 'You count the shelves now and then rather than keeping a running count, so this is ' +
            'what the last count found plus what you have bought since. It is not what is on the ' +
            'shelf today, and it cannot be until you count again.'
          : null,
    };
  }

  async getLowStock(): Promise<LowStockItem[]> {
    const products = await this.products.findStockProducts();
    const items: LowStockItem[] = [];
    for (const product of products) {
      if (product.reorderLevel === null) continue;
      const onHand = quantityOnHand(await this.layers.findOpenLayers(product.id));
      if (onHand.lessThan(product.reorderLevel)) {
        items.push({
          product,
          quantityOnHand: onHand,
          reorderLevel: product.reorderLevel,
          shortfall: product.reorderLevel.minus(onHand),
        });
      }
    }
    return items;
  }

  async listMovements(filter: { productId?: string; limit?: number } = {}) {
    return this.movements.findMany(filter);
  }

  async explainMovement(movementId: string) {
    const movement = await this.movements.findById(movementId);
    if (!movement) throw new NotFoundError(`Stock movement ${movementId} does not exist`);
    return { movement, consumptions: await this.detailConsumptions(movementId) };
  }

  /**
   * FR-93's method-comparison preview: the same physical facts under every
   * method, side by side, BEFORE the choice is made.
   *
   * ── Why this exists as its own thing ──────────────────────────────────
   *
   * AC-147: the chosen method changes BOTH the reported profit and the
   * reported assets. A founder asked to pick between four words has no way
   * to see that; a founder shown four different profits on their own stock
   * does. This runs the real costing functions over the real layers — it is
   * not an illustration with made-up numbers — and it writes nothing.
   */
  async compareMethods(productId: string, quantitySold: string): Promise<MethodComparison> {
    const product = await this.requireStockProduct(productId);
    const quantity = this.requirePositiveQuantity(quantitySold, 'how many you sold');
    const openLayers = await this.layers.findOpenLayers(product.id);
    const available = quantityOnHand(openLayers);
    const totalValue = valueOfLayers(openLayers);
    const layers = openLayers.map(toCostLayerInput);

    const methods: CostingMethod[] = ['FIFO', 'LIFO', 'WEIGHTED_AVERAGE', 'SPECIFIC'];
    const rows: MethodComparisonRow[] = methods.map((method) => {
      const base = {
        method,
        label: COSTING_METHOD_DESCRIPTION[method],
        caution: costingMethodCaution(method),
      };
      if (quantity.greaterThan(available)) {
        return {
          ...base,
          costOfGoodsSold: ZERO,
          endingInventory: totalValue,
          unavailableReason: `There are only ${available.toString()} on the shelf.`,
        };
      }
      if (method === 'SPECIFIC' && !product.isSerialized) {
        // Named rather than dropped from the list. A method missing from a
        // side-by-side reads as an endorsement of the others.
        return {
          ...base,
          costOfGoodsSold: ZERO,
          endingInventory: totalValue,
          unavailableReason:
            'This needs every item to have a number of its own, and this one does not.',
        };
      }

      const effective = comparableLayers(method, layers, totalValue, available);
      const plan = planConsumption(method, effective, quantity, {
        // Under specific identification the comparison has to choose SOME
        // units, and it chooses the oldest — stated here rather than hidden,
        // because with serials the founder picks the actual units and the
        // real figure will differ from this preview if they pick others.
        serialNumbers: effective
          .filter((layer) => layer.serialNumber !== null)
          .slice(0, Number(quantity.toFixed(0)))
          .map((layer) => layer.serialNumber as string),
      });
      return {
        ...base,
        costOfGoodsSold: plan.totalCost,
        endingInventory: totalValue.minus(plan.totalCost),
        unavailableReason: null,
      };
    });

    return {
      productId: product.id,
      quantitySold: quantity,
      quantityAvailable: available,
      costOfGoodsAvailableForSale: totalValue,
      rows,
    };
  }

  // ══════════════════════════════════════════════════════════════════════
  //  Stock counts (FR-96, IE-08)
  // ══════════════════════════════════════════════════════════════════════

  async startStockCount(input: StartStockCountInput): Promise<StockCount> {
    return this.counts.create({
      id: generateId(),
      countDate: input.countDate,
      inventorySystem: await this.policies.getInventorySystem(),
      notes: input.notes ?? null,
      createdByFounderId: input.createdByFounderId,
    });
  }

  /**
   * Records what was found on the shelves, against what the books say.
   *
   * The expected side is computed HERE and STORED, not recomputed when the
   * count is read back — see the schema's own note. A variance whose
   * "expected" figure moves after the fact is not a variance.
   */
  async saveStockCount(input: SaveStockCountInput): Promise<StockCountWithLines> {
    const count = await this.counts.findById(input.stockCountId);
    if (!count) throw new NotFoundError(`Stock count ${input.stockCountId} does not exist`);
    if (count.status === 'COMPLETED') {
      throw new ValidationError('This count is finished. Start a new one to record another.');
    }

    const rows = [];
    for (const line of input.lines) {
      const product = await this.requireStockProduct(line.productId);
      const counted = this.requireQuantity(line.countedQuantity, 'the number you counted');
      const openLayers = await this.layers.findOpenLayers(product.id);
      const expectedQuantity = quantityOnHand(openLayers);
      const expectedValue = valueOfLayers(openLayers);

      const variance = counted.minus(expectedQuantity);
      // The value of the variance is what the MISSING or EXTRA units are
      // worth at the price the books carry them at — average of what is on
      // hand, which is the only figure available for units that are not
      // there to be identified.
      const unitValue = expectedQuantity.isZero()
        ? ZERO
        : unitCostOf(expectedValue, expectedQuantity);
      const countedValue = counted.times(unitValue).toDecimalPlaces(2, Decimal.ROUND_FLOOR);

      rows.push({
        id: generateId(),
        stockCountId: count.id,
        productId: product.id,
        expectedQuantity,
        expectedValue,
        countedQuantity: counted,
        countedValue,
        variance,
        varianceValue: countedValue.minus(expectedValue),
      });
    }

    const written = await this.counts.replaceLines(count.id, rows);
    if (!written) {
      throw new ValidationError('This count is finished. Start a new one to record another.');
    }
    return (await this.counts.findWithLines(count.id)) as StockCountWithLines;
  }

  /**
   * Closes the count and, in perpetual mode, records what it found.
   *
   *   short   Dr Inventory Shrinkage   Cr Inventory
   *   over    Dr Inventory             Cr Inventory Shrinkage
   *
   * ── The honest note, and why it differs by system (AC-143, IE-08) ─────
   *
   * A perpetual business can MEASURE shrinkage, because it has a running
   * figure to compare the shelf against. A periodic business structurally
   * cannot: its cost-of-sales equation assumes everything it no longer has
   * was sold, so theft and breakage are inside that figure and cannot be
   * separated from it. So in periodic mode this count posts NOTHING — it is
   * the input to the period-end worksheet — and the note says exactly that
   * rather than implying a precision the system does not have.
   */
  async completeStockCount(input: CompleteStockCountInput): Promise<StockCountResult> {
    const count = await this.counts.findWithLines(input.stockCountId);
    if (!count) throw new NotFoundError(`Stock count ${input.stockCountId} does not exist`);
    if (count.status === 'COMPLETED') {
      throw new ValidationError('This count is already finished.');
    }
    if (count.lines.length === 0) {
      throw new ValidationError('There is nothing counted yet. Record what you found first.');
    }

    let shrinkageValue = ZERO;
    let overageValue = ZERO;
    for (const line of count.lines) {
      if (line.variance.isNegative()) shrinkageValue = shrinkageValue.minus(line.varianceValue);
      else overageValue = overageValue.plus(line.varianceValue);
    }

    if (count.inventorySystem === 'PERIODIC') {
      const closed = await this.counts.markCompleted(count.id, {
        journalEntryId: null,
        completedAt: new Date(),
      });
      if (!closed) throw new ValidationError('This count is already finished.');

      // ── FR-96 / IE-08: "logged" applies to stock counts too ──────────
      //
      // A completed count is the final figure the period-end worksheet
      // reads as ending inventory. Recording who closed it and what the
      // net variance was is the same principle as FR-99's costing-method
      // rule: the action changes a number that every downstream report
      // trusts, so it must be explainable from the chain months later.
      // Written directly — not through the bus — for the same reason as
      // changeCostingMethod: the count status is a setting change, not a
      // posting, so no journal.posted event exists to carry it.
      await this.audit.record({
        eventType: 'inventory.stock-count-completed',
        entityType: 'stock-count',
        entityId: count.id,
        founderId: input.completedByFounderId,
        payload: {
          countDate: count.countDate.toISOString().slice(0, 10),
          inventorySystem: count.inventorySystem,
          lineCount: count.lines.length,
          shrinkageValue: shrinkageValue.toFixed(2),
          overageValue: overageValue.toFixed(2),
          netVarianceValue: overageValue.minus(shrinkageValue).toFixed(2),
          entryId: null,
        },
        occurredAt: new Date().toISOString(),
        requestId: null,
        correlationId: null,
      });

      return {
        count: (await this.counts.findWithLines(count.id)) as StockCountWithLines,
        shrinkageValue: ZERO,
        overageValue: ZERO,
        entryId: null,
        note: SHRINKAGE_NOTE,
      };
    }

    const net = overageValue.minus(shrinkageValue);
    if (net.isZero()) {
      const closed = await this.counts.markCompleted(count.id, {
        journalEntryId: null,
        completedAt: new Date(),
      });
      if (!closed) throw new ValidationError('This count is already finished.');
      return {
        count: (await this.counts.findWithLines(count.id)) as StockCountWithLines,
        shrinkageValue: ZERO,
        overageValue: ZERO,
        entryId: null,
        note: 'The shelves match your records exactly, so there is nothing to correct.',
      };
    }

    const [inventoryAccount, shrinkageAccount] = await Promise.all([
      this.resolver.resolve('INVENTORY'),
      this.resolver.resolve('INVENTORY_SHRINKAGE'),
    ]);

    const result = await this.runWrite(async (ctx) => {
      // The layers have to move too, or the register and the entry disagree
      // from the moment the count closes — which is precisely what INV-11
      // exists to catch, and it would catch this.
      for (const line of count.lines) {
        if (line.variance.isZero()) continue;
        const product = await this.requireStockProduct(line.productId);
        if (line.variance.isNegative()) {
          await this.planAndApply(ctx, {
            product,
            movementId: await this.recordCountMovement(ctx, {
              count,
              line,
              productId: product.id,
              founderId: input.completedByFounderId,
            }),
            method: await this.effectiveCostingMethod(product),
            quantity: line.variance.negated(),
            serialNumbers: undefined,
            shortfallMessage: 'write off',
          });
        } else {
          // Found MORE than the books knew about. It arrives as a new layer,
          // costed at what the rest of that product is carried at — there is
          // no purchase behind it to read a real cost from, and using the
          // book's own average is the only figure that does not invent one.
          const movementId = await this.recordCountMovement(ctx, {
            count,
            line,
            productId: product.id,
            founderId: input.completedByFounderId,
          });
          await this.createLayersForPurchase(ctx, {
            product,
            movementId,
            acquiredAt: count.countDate,
            quantity: line.variance,
            totalCost: line.varianceValue,
            method: await this.effectiveCostingMethod(product),
            serialNumbers: undefined,
          });
        }
      }

      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        // EXPENSE, not a type of its own: `JournalEntryType` describes the
        // family of action, and a count correction either charges a cost
        // (stock is short) or reverses one (stock was found). `isAdjusting`
        // below is what actually distinguishes it, and it is the flag
        // Trigger 10 reads.
        entryType: 'EXPENSE',
        entryDate: count.countDate,
        createdByFounderId: input.completedByFounderId,
        reason: `Stock count on ${count.countDate.toISOString().slice(0, 10)}`,
        sourceType: STOCK_COUNT_SOURCE_TYPE,
        sourceId: count.id,
        // TR-ADJ-02: a count correction is an ADJUSTING entry, so it can
        // still land in a period that is being closed — which is exactly
        // when a count is taken.
        isAdjusting: true,
        lines: net.isNegative()
          ? [
              { accountId: shrinkageAccount.id, debit: net.negated() },
              { accountId: inventoryAccount.id, credit: net.negated() },
            ]
          : [
              { accountId: inventoryAccount.id, debit: net },
              { accountId: shrinkageAccount.id, credit: net },
            ],
      });

      const closed = await ctx.stockCountRepository.markCompleted(count.id, {
        journalEntryId: entry.id,
        completedAt: new Date(),
      });
      if (!closed) {
        // Somebody else closed it between the read and the write. Throwing
        // rolls the entry back out with it, which is why the entry and the
        // close share one transaction — two shrinkage entries for one shelf
        // would be a real, permanent overstatement of cost.
        throw new ValidationError('This count was finished by someone else a moment ago.');
      }

      return entry;
    });

    this.publishPosted(result, input.completedByFounderId);

    // Same principle as the periodic branch above: count completion is an
    // auditable closure. In perpetual mode the entry id is known, so it is
    // included in the payload for cross-reference with the journal chain.
    await this.audit.record({
      eventType: 'inventory.stock-count-completed',
      entityType: 'stock-count',
      entityId: count.id,
      founderId: input.completedByFounderId,
      payload: {
        countDate: count.countDate.toISOString().slice(0, 10),
        inventorySystem: count.inventorySystem,
        lineCount: count.lines.length,
        shrinkageValue: shrinkageValue.toFixed(2),
        overageValue: overageValue.toFixed(2),
        netVarianceValue: overageValue.minus(shrinkageValue).toFixed(2),
        entryId: result.id,
      },
      occurredAt: new Date().toISOString(),
      requestId: null,
      correlationId: null,
    });

    return {
      count: (await this.counts.findWithLines(count.id)) as StockCountWithLines,
      shrinkageValue,
      overageValue,
      entryId: result.id,
      note:
        'You keep a running count, so this difference can be measured on its own rather than ' +
        'disappearing into what your sales cost you.',
    };
  }

  async getStockCount(id: string): Promise<StockCountWithLines> {
    const count = await this.counts.findWithLines(id);
    if (!count) throw new NotFoundError(`Stock count ${id} does not exist`);
    return count;
  }

  async listStockCounts(limit?: number): Promise<StockCount[]> {
    return this.counts.findMany(limit);
  }

  // ══════════════════════════════════════════════════════════════════════
  //  Cost of goods sold, period end (M11 — FR-101, FR-102, TR-INV-04)
  // ══════════════════════════════════════════════════════════════════════

  /**
   * Every term of the equation, computed once, here (TR-INV-04).
   *
   * The four temporary-account terms are read from the LEDGER through the
   * balance engine's existing period-movement primitive, not from the
   * movement records — see the note in `inventory-movement-repository`. The
   * beginning inventory is the Inventory account's balance the day before
   * the period opened, which is the same figure the previous period's
   * Balance Sheet showed.
   */
  async computePeriodicCogs(
    periodStart: Date,
    periodEnd: Date,
    stockCountId?: string,
  ): Promise<CogsWorksheet> {
    if (periodEnd < periodStart) {
      throw new ValidationError('The end of the period cannot come before its start');
    }

    const [inventory, purchases, freightIn, purchaseReturns, purchaseDiscounts] = await Promise.all(
      [
        this.resolver.resolve('INVENTORY'),
        this.resolver.resolve('PURCHASES'),
        this.resolver.resolve('FREIGHT_IN'),
        // These two may not be bound at all, and an unbound one means the
        // business has recorded none — 0.00 is the true term, not an error.
        this.resolver.tryResolve('PURCHASE_RETURNS'),
        this.resolver.tryResolve('PURCHASE_DISCOUNTS'),
      ],
    );

    const dayBefore = new Date(periodStart.getTime() - 24 * 60 * 60 * 1000);

    const [beginningInventory, purchasesTotal, freightTotal, returnsTotal, discountsTotal] =
      await Promise.all([
        this.balances.getAccountBalance(inventory.id, dayBefore),
        this.balances.getAccountMovementForPeriod(purchases.id, periodStart, periodEnd),
        this.balances.getAccountMovementForPeriod(freightIn.id, periodStart, periodEnd),
        purchaseReturns
          ? this.balances.getAccountMovementForPeriod(purchaseReturns.id, periodStart, periodEnd)
          : Promise.resolve(ZERO),
        purchaseDiscounts
          ? this.balances.getAccountMovementForPeriod(purchaseDiscounts.id, periodStart, periodEnd)
          : Promise.resolve(ZERO),
      ]);

    let endingInventory = ZERO;
    let countId: string | null = null;
    if (stockCountId) {
      const count = await this.counts.findWithLines(stockCountId);
      if (!count) throw new NotFoundError(`Stock count ${stockCountId} does not exist`);
      endingInventory = count.lines.reduce((total, line) => total.plus(line.countedValue), ZERO);
      countId = count.id;
    }

    return buildCogsWorksheet({
      periodStart,
      periodEnd,
      beginningInventory,
      purchases: purchasesTotal,
      // Contra-expense accounts carry a credit balance, so their period
      // movement comes back NEGATIVE under the balance engine's
      // normal-balance signing. The worksheet's terms are all stated as
      // positive amounts that are then added or subtracted, so the sign is
      // flipped here — once, in the one place that knows which convention
      // each side uses.
      purchaseReturns: returnsTotal.negated(),
      purchaseDiscounts: discountsTotal.negated(),
      freightIn: freightTotal,
      endingInventory,
      stockCountId: countId,
    });
  }

  /**
   * The seven-line period-end entry (Document 1 §3.5).
   *
   * Requires a completed count, and that is not bureaucracy: cost of goods
   * sold is the BALANCING figure of this entry, so an ending inventory that
   * was estimated rather than counted would put the estimate's error
   * straight into reported profit, where nothing downstream could see it.
   */
  async recordPeriodicCogs(input: RecordPeriodicCogsInput): Promise<RecordedPeriodicCogs> {
    const system = await this.policies.getInventorySystem();
    if (system !== 'PERIODIC') {
      throw new ValidationError(
        'You keep a running count, so what your sales cost you is already recorded with each ' +
          'sale. There is nothing to work out at the end of the period.',
      );
    }

    const count = await this.counts.findById(input.stockCountId);
    if (!count) throw new NotFoundError(`Stock count ${input.stockCountId} does not exist`);
    if (count.status !== 'COMPLETED') {
      throw new ValidationError('Finish the stock count first, so the closing figure is settled.');
    }

    const worksheet = await this.computePeriodicCogs(
      input.periodStart,
      input.periodEnd,
      input.stockCountId,
    );

    if (worksheet.costOfGoodsSold.isNegative()) {
      throw new ValidationError(
        `The count says you are holding ${worksheet.endingInventory.toFixed(2)} of stock, which is ` +
          `more than the ${worksheet.goodsAvailableForSale.toFixed(2)} you started with and bought. ` +
          'Check the count before recording this.',
      );
    }

    const roles = periodicClosingEntryLines(worksheet);
    const accounts = new Map<string, string>();
    for (const line of roles) {
      if (accounts.has(line.role)) continue;
      const account = await this.resolver.resolve(line.role);
      accounts.set(line.role, account.id);
    }

    const entry = await this.runWrite(async (ctx) =>
      this.journalPosting.postWithinTransaction(ctx, {
        entryType: 'EXPENSE',
        entryDate: input.periodEnd,
        createdByFounderId: input.createdByFounderId,
        reason: `What your sales cost you, ${input.periodStart.toISOString().slice(0, 10)} to ${input.periodEnd.toISOString().slice(0, 10)}`,
        sourceType: STOCK_COUNT_SOURCE_TYPE,
        sourceId: count.id,
        isAdjusting: true,
        lines: roles.map((line) => ({
          accountId: accounts.get(line.role) as string,
          ...(line.side === 'DEBIT' ? { debit: line.amount } : { credit: line.amount }),
        })),
      }),
    );

    this.publishPosted(entry, input.createdByFounderId);

    // ── Period-end COGS is a one-shot, irreversible posting ───────────
    //
    // Once this entry lands the temporary accounts are cleared and the
    // COGS figure is on the face of the Income Statement. Who posted it,
    // when, and against which stock count and period are the questions
    // an auditor will ask — and they belong in the hash-chained trail,
    // not just in the event bus's best-effort log. The journal.posted
    // subscriber writes a chain entry for the entry itself; this one
    // anchors the DECISION — the period, the count, the founder who
    // chose to close — which is a different and complementary record.
    await this.audit.record({
      eventType: 'inventory.periodic-cogs-posted',
      entityType: 'stock-count',
      entityId: count.id,
      founderId: input.createdByFounderId,
      payload: {
        periodStart: input.periodStart.toISOString().slice(0, 10),
        periodEnd: input.periodEnd.toISOString().slice(0, 10),
        stockCountId: count.id,
        entryId: entry.id,
        costOfGoodsSold: worksheet.costOfGoodsSold.toFixed(2),
        beginningInventory: worksheet.beginningInventory.toFixed(2),
        endingInventory: worksheet.endingInventory.toFixed(2),
      },
      occurredAt: new Date().toISOString(),
      requestId: null,
      correlationId: null,
    });

    return { worksheet, entryId: entry.id };
  }

  // ══════════════════════════════════════════════════════════════════════
  //  Internals
  // ══════════════════════════════════════════════════════════════════════

  private async runWrite<T>(fn: (ctx: InventoryWriteContext) => Promise<T>): Promise<T> {
    try {
      return await this.uow.runSerializable(fn);
    } catch (error) {
      // A trigger rejection — the fiscal period lock (Trigger 10), the
      // balance check (Trigger 1), the layer CHECK constraint — must surface
      // as its own 422 rather than a generic 500, exactly as every other
      // composed write in this codebase does it.
      throw rethrowKnownOrMapDatabaseError(error);
    }
  }

  /**
   * Takes stock off the shelf: plans the consumption, applies it to the
   * layers, and hands back the plan for the caller to write consumption
   * rows from.
   *
   * ── The three defences against overselling, all inside one transaction ─
   *
   *   1. `lockProductLayers` takes a row lock on the product's layers BEFORE
   *      any of them is read, so a second sale of the last unit waits.
   *   2. `consume` is conditional and reports whether it matched; a `false`
   *      throws, which rolls this whole transaction back — including the
   *      entry that was about to be written against a costing that is no
   *      longer true.
   *   3. The CHECK constraint on the layer, which holds with every line of
   *      this method deleted.
   */
  private async planAndApply(
    ctx: InventoryWriteContext,
    args: {
      product: Product;
      movementId: string;
      method: CostingMethod;
      quantity: Prisma.Decimal;
      serialNumbers: string[] | undefined;
      shortfallMessage: string;
    },
  ): Promise<{ consumptions: PlannedConsumption[]; totalCost: Prisma.Decimal }> {
    await ctx.inventoryLayerRepository.lockProductLayers(args.product.id);
    const openLayers = await ctx.inventoryLayerRepository.findOpenLayers(args.product.id);

    if (args.method === 'SPECIFIC' && (args.serialNumbers?.length ?? 0) === 0) {
      throw new ValidationError(
        'This item is tracked one by one, so say which ones these are before recording it.',
      );
    }

    const plan = planConsumption(args.method, openLayers.map(toCostLayerInput), args.quantity, {
      serialNumbers: args.serialNumbers,
    });

    if (plan.shortfall.greaterThan(ZERO)) {
      // IE-09. See `recordSale`'s header for why there is no override.
      const available = args.quantity.minus(plan.shortfall);
      throw new ValidationError(
        `You have ${available.toString()} of these, and this would ${args.shortfallMessage} ` +
          `${args.quantity.toString()}. Record what you actually bought first, or change the ` +
          'number here.',
      );
    }

    for (const consumption of plan.consumptions) {
      const applied = await ctx.inventoryLayerRepository.consume(consumption.layerId, {
        quantity: consumption.quantityConsumed,
        cost: consumption.totalCost,
      });
      if (!applied) {
        throw new ValidationError(
          'Someone else recorded a movement of this item a moment ago. Check what is on the ' +
            'shelf and try again.',
        );
      }
    }

    return { consumptions: plan.consumptions, totalCost: plan.totalCost };
  }

  /**
   * Brings stock in, and — under weighted average — rebases the layers.
   *
   * ── Why the rebase writes CONSUMPTION rows ────────────────────────────
   *
   * Moving average collapses everything on hand into one synthetic layer at
   * the new average (TRD §5.4). Zeroing the old layers without recording
   * anything would break the one property TR-INV-03 asks a verification
   * check to prove: that a layer's remaining figures equal what came in
   * less what was consumed out of it. So the old layers are CONSUMED into
   * the purchase movement, and the consumption rows say so.
   *
   * That is not bookkeeping for its own sake. It is what keeps the chain
   * traceable: the synthetic layer names the movement that formed it, and
   * that movement's consumptions name every layer that went into it. The
   * per-supplier identity is genuinely gone — that is what averaging means
   * — but the arithmetic is not.
   *
   * Consumption rows on a PURCHASE therefore mean "folded into the average",
   * never "sold". INV-12 sums only SALE movements for exactly this reason.
   */
  private async createLayersForPurchase(
    ctx: InventoryWriteContext,
    args: {
      product: Product;
      movementId: string;
      acquiredAt: Date;
      quantity: Prisma.Decimal;
      totalCost: Prisma.Decimal;
      method: CostingMethod;
      serialNumbers: string[] | undefined;
    },
  ): Promise<{ layer: InventoryLayer | null; foldedIn: PlannedConsumption[] }> {
    if (args.method === 'SPECIFIC') {
      // One serial, one unit, one layer — that IS specific identification.
      const serials = args.serialNumbers ?? [];
      const perUnit = unitCostOf(args.totalCost, args.quantity);
      let last: InventoryLayer | null = null;
      let allocated = ZERO;
      for (const [index, serial] of serials.entries()) {
        // The residual goes to the LAST unit, so the layers sum to what was
        // actually paid — the same rule this module applies everywhere else
        // that money is divided.
        const cost =
          index === serials.length - 1
            ? args.totalCost.minus(allocated)
            : perUnit.toDecimalPlaces(2, Decimal.ROUND_FLOOR);
        allocated = allocated.plus(cost);
        last = await ctx.inventoryLayerRepository.create({
          id: generateId(),
          productId: args.product.id,
          acquiredAt: args.acquiredAt,
          sourceType: LAYER_SOURCE_TYPE,
          sourceId: args.movementId,
          quantityIn: new Decimal(1),
          unitCost: cost,
          totalCost: cost,
          serialNumber: serial,
        });
      }
      return { layer: last, foldedIn: [] };
    }

    if (args.method !== 'WEIGHTED_AVERAGE') {
      const layer = await ctx.inventoryLayerRepository.create({
        id: generateId(),
        productId: args.product.id,
        acquiredAt: args.acquiredAt,
        sourceType: LAYER_SOURCE_TYPE,
        sourceId: args.movementId,
        quantityIn: args.quantity,
        unitCost: unitCostOf(args.totalCost, args.quantity),
        totalCost: args.totalCost,
      });
      return { layer, foldedIn: [] };
    }

    await ctx.inventoryLayerRepository.lockProductLayers(args.product.id);
    const openLayers = await ctx.inventoryLayerRepository.findOpenLayers(args.product.id);
    const rebased = rebaseToMovingAverage(openLayers, args.quantity, args.totalCost);

    // Empty every existing layer INTO this purchase, recording each as a
    // consumption so the chain stays derivable.
    const foldedIn: PlannedConsumption[] = [];
    for (const layer of openLayers) {
      const applied = await ctx.inventoryLayerRepository.consume(layer.id, {
        quantity: layer.quantityRemaining,
        cost: layer.costRemaining,
      });
      if (!applied) {
        throw new ValidationError(
          'Someone else recorded a movement of this item a moment ago. Check what is on the ' +
            'shelf and try again.',
        );
      }
      foldedIn.push({
        layerId: layer.id,
        quantityConsumed: layer.quantityRemaining,
        unitCost: layer.unitCost,
        totalCost: layer.costRemaining,
        emptiedLayer: true,
      });
    }
    if (foldedIn.length > 0) {
      await ctx.inventoryMovementRepository.createConsumptions(
        this.consumptionRows(args.movementId, foldedIn),
      );
    }

    const layer = await ctx.inventoryLayerRepository.create({
      id: generateId(),
      productId: args.product.id,
      acquiredAt: args.acquiredAt,
      sourceType: LAYER_SOURCE_TYPE,
      sourceId: args.movementId,
      quantityIn: rebased.quantity,
      unitCost: rebased.unitCost,
      totalCost: rebased.totalCost,
    });
    return { layer, foldedIn };
  }

  private async recordCountMovement(
    ctx: InventoryWriteContext,
    args: {
      count: StockCountWithLines;
      line: { variance: Prisma.Decimal; varianceValue: Prisma.Decimal };
      productId: string;
      founderId: string;
    },
  ): Promise<string> {
    const movementId = generateId();
    await ctx.inventoryMovementRepository.create({
      id: movementId,
      productId: args.productId,
      movementDate: args.count.countDate,
      movementType: 'COUNT',
      quantity: args.line.variance,
      totalCost: args.line.varianceValue.abs(),
      inventorySystem: args.count.inventorySystem,
      // Stamped to the COUNT, not to itself: several products' variances
      // belong to one shelf-walk and one entry, and the stamp is what makes
      // them findable as that one event.
      sourceType: STOCK_COUNT_SOURCE_TYPE,
      sourceId: args.count.id,
      createdByFounderId: args.founderId,
    });
    return movementId;
  }

  private consumptionRows(
    movementId: string,
    consumptions: PlannedConsumption[],
  ): CreateLayerConsumptionData[] {
    return consumptions.map((consumption) => ({
      id: generateId(),
      inventoryMovementId: movementId,
      inventoryLayerId: consumption.layerId,
      quantityConsumed: consumption.quantityConsumed,
      unitCost: consumption.unitCost,
      totalCost: consumption.totalCost,
    }));
  }

  /**
   * TR-INV-01 made readable: which purchase each taka of this movement's
   * cost came from.
   *
   * The layers are fetched through `findByIds` in ONE query rather than one
   * per consumption — a sale that swept twelve layers would otherwise be
   * twelve round trips to render one row of history.
   */
  private async detailConsumptions(movementId: string): Promise<ConsumptionDetail[]> {
    const rows = await this.movements.findConsumptions(movementId);
    if (rows.length === 0) return [];
    const layers = await this.layers.findByIds(rows.map((row) => row.inventoryLayerId));
    const byId = new Map(layers.map((layer) => [layer.id, layer]));
    return rows.map((row) => {
      const layer = byId.get(row.inventoryLayerId);
      return {
        layerId: row.inventoryLayerId,
        // A consumption cannot exist without its layer — the foreign key
        // says so — so this fallback is unreachable rather than defensive.
        // It is here because the alternative is a non-null assertion, and a
        // wrong date is easier to notice than a crash in a read path.
        acquiredAt: layer?.acquiredAt ?? row.createdAt,
        quantityConsumed: row.quantityConsumed,
        unitCost: row.unitCost,
        totalCost: row.totalCost,
        serialNumber: layer?.serialNumber ?? null,
      };
    });
  }

  private async requireProduct(id: string): Promise<Product> {
    const product = await this.products.findById(id);
    if (!product) throw new NotFoundError(`Product ${id} does not exist`);
    return product;
  }

  private async requireStockProduct(id: string): Promise<Product> {
    const product = await this.requireProduct(id);
    if (product.productType !== 'STOCK' || product.inventoryAccountId === null) {
      throw new ValidationError(
        `"${product.name}" is not something you hold on a shelf, so there is nothing to count or ` +
          'value for it.',
      );
    }
    return product;
  }

  private requireQuantity(value: string, label: string): Prisma.Decimal {
    let quantity: Prisma.Decimal;
    try {
      quantity = new Decimal(value);
    } catch {
      throw new ValidationError(`${label} is not a number`);
    }
    if (quantity.isNegative()) throw new ValidationError(`${label} cannot be less than zero`);
    return quantity;
  }

  private requirePositiveQuantity(value: string, label: string): Prisma.Decimal {
    const quantity = this.requireQuantity(value, label);
    if (quantity.isZero()) throw new ValidationError(`${label} has to be more than zero`);
    return quantity;
  }

  private requireAmount(value: string, label: string): Prisma.Decimal {
    let amount: Prisma.Decimal;
    try {
      amount = new Decimal(value);
    } catch {
      throw new ValidationError(`${label} is not an amount`);
    }
    if (amount.isNegative()) throw new ValidationError(`${label} cannot be less than zero`);
    return amount.toDecimalPlaces(2);
  }

  /** Best-effort, post-commit only — `postWithinTransaction` publishes
   * nothing on its own, so `journal.posted` is republished here so the
   * Dashboard, Timeline and Audit Trail see these entries like any other
   * normal recording (the same reasoning as the depreciation engine's). */
  private publishPosted(entry: JournalEntryWithLines, founderId: string): void {
    try {
      this.events.publish(
        createEvent('journal.posted', {
          entryId: entry.id,
          referenceNumber: entry.referenceNumber,
          entryType: entry.entryType,
          createdByFounderId: founderId,
        }),
      );
    } catch {
      // Deliberately swallowed — same reasoning as every other post-commit
      // publisher in this codebase.
    }
  }
}

/** A count's variance entries are stamped to the COUNT rather than to a
 * movement, because one shelf-walk produces one entry across many products
 * and the entry has to be findable from the count a founder is looking at. */
export const STOCK_COUNT_SOURCE_TYPE = 'STOCK_COUNT';

function toCostLayerInput(layer: InventoryLayer): CostLayerInput {
  return {
    id: layer.id,
    acquiredAt: layer.acquiredAt,
    createdAt: layer.createdAt,
    quantityRemaining: layer.quantityRemaining,
    unitCost: layer.unitCost,
    costRemaining: layer.costRemaining,
    serialNumber: layer.serialNumber,
  };
}

/**
 * The layers a method WOULD be working with, for the comparison preview.
 *
 * Weighted average is the one that cannot simply reuse the real layers: a
 * business running FIFO holds several layers at different costs, and asking
 * "what would average cost have produced" means asking what ONE layer at
 * the blended cost would produce. So the comparison builds that layer, from
 * the same two figures the real rebase would use.
 */
function comparableLayers(
  method: CostingMethod,
  layers: CostLayerInput[],
  totalValue: Prisma.Decimal,
  totalQuantity: Prisma.Decimal,
): CostLayerInput[] {
  if (method !== 'WEIGHTED_AVERAGE' || layers.length <= 1) return layers;
  const first = layers[0] as CostLayerInput;
  return [
    {
      id: first.id,
      acquiredAt: first.acquiredAt,
      createdAt: first.createdAt,
      quantityRemaining: totalQuantity,
      unitCost: unitCostOf(totalValue, totalQuantity),
      costRemaining: totalValue,
      serialNumber: null,
    },
  ];
}

export const inventoryService = new InventoryServiceImpl();

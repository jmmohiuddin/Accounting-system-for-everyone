import { Prisma, type CostingMethod } from '@prisma/client';

const { Decimal } = Prisma;
const ZERO = new Decimal(0);

/** Money. Two decimal places, always (Architecture AR-07). */
const MONEY_DP = 2;
/**
 * A unit cost is money DIVIDED BY A QUANTITY, which is not money and must
 * not be rounded like it. Six places, matching the column, because rounding
 * an average of 132.2222 to 132.22 before multiplying it by ten thousand
 * units is how a weighted average quietly loses hundreds of taka.
 */
const UNIT_COST_DP = 6;

/**
 * ═══════════════════════════════════════════════════════════════════════
 * The four cost-flow assumptions (AC-144…AC-146, TRD §5.4)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Pure functions. No database, no clock, no account resolution — so every
 * figure in here is testable against a hand-computed example, which is the
 * only way FR-92's promise ("the same facts produce different COGS under
 * different methods") can be shown to be true rather than asserted.
 *
 * ── The rounding rule, stated once (ER-10) ─────────────────────────────
 *
 * Every consumption is FLOORED to the paisa, matching this codebase's
 * existing convention (`adjustment-service/rounding.ts`,
 * `loan-service/schedule.ts`), and the residual has exactly one place to
 * go: **the consumption that empties a layer takes that layer's entire
 * remaining cost.**
 *
 * Two consequences, both deliberate:
 *
 *   1. Cost of goods sold is never OVERSTATED by rounding. The fraction of
 *      a paisa stays with the stock that is still on the shelf, and is
 *      charged the day that stock is sold. Profit is therefore never
 *      flattered by a rounding rule.
 *
 *   2. A layer's consumptions sum to its `totalCost` EXACTLY once it is
 *      empty. Nothing is lost and nothing is invented, which is what makes
 *      "inventory value equals the sum of what is left" (IE-10 / INV-11)
 *      an equality rather than an approximation.
 *
 * This is why `costRemaining` is a stored column and not `quantityRemaining
 * × unitCost` computed on read: after the sale in the worked example below,
 * ten units remain whose unit cost is 132.222222 — which multiplies out to
 * 1,322.22 while the money actually still in the layer is 1,322.23. The
 * stored figure is the true one; the multiplication is the approximation.
 *
 * ── The worked example this module is tested against ───────────────────
 *
 * One product. Four events, deliberately at three different unit costs so
 * the methods cannot coincide:
 *
 *     1 Mar   buy  10 @ 100.00  = 1,000.00
 *    10 Mar   buy  10 @ 120.00  = 1,200.00
 *    15 Mar   sell 12
 *    20 Mar   buy  10 @ 150.00  = 1,500.00
 *    25 Mar   sell  8
 *
 * 30 units bought for 3,700.00; 20 sold; 10 left. Every method must satisfy
 * `COGS + ending inventory = 3,700.00`, and each reaches a different split:
 *
 *   FIFO      sale 1: 10 × 100.00 + 2 × 120.00 = 1,240.00
 *             sale 2:  8 × 120.00              =   960.00
 *             COGS 2,200.00 · ending 1,500.00 (the whole 20 Mar layer)
 *
 *   LIFO      sale 1: 10 × 120.00 + 2 × 100.00 = 1,400.00
 *             sale 2:  8 × 150.00              = 1,200.00
 *             COGS 2,600.00 · ending 1,100.00 (8 × 100.00 + 2 × 150.00)
 *
 *   MOVING    after 10 Mar: 20 units, 2,200.00, so 110.000000 each
 *   AVERAGE   sale 1: 12 × 110.000000          = 1,320.00
 *             leaving 8 units and 880.00
 *             after 20 Mar: 18 units, 2,380.00, so 132.222222 each
 *             sale 2:  8 × 132.222222 = 1,057.777776, floored = 1,057.77
 *             COGS 2,377.77 · ending 1,322.23
 *
 * Three methods, one set of physical facts, three different profits and
 * three different Balance Sheets — which is AC-147 exactly, and the reason
 * FR-93 offers the comparison before the choice is made.
 */

/** One layer, as the costing functions need it. Deliberately not the Prisma
 * row: these functions must be callable from a test with hand-written
 * literals, and from a preview that has no layers in the database at all. */
export interface CostLayerInput {
  id: string;
  /** When the stock ARRIVED — what FIFO and LIFO order by. */
  acquiredAt: Date;
  /** Tie-break for two layers that arrived on the same day. Insertion
   * order, so "oldest first" stays a total order rather than an arbitrary
   * one that could differ between two reads. */
  createdAt: Date;
  quantityRemaining: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  costRemaining: Prisma.Decimal;
  serialNumber: string | null;
}

/** One line of the answer to "which purchase did this cost come from?"
 * (TR-INV-01). */
export interface PlannedConsumption {
  layerId: string;
  quantityConsumed: Prisma.Decimal;
  /** The LAYER's unit cost, carried through unchanged. */
  unitCost: Prisma.Decimal;
  totalCost: Prisma.Decimal;
  /** True when this consumption emptied the layer, and therefore took its
   * whole remaining cost rather than a floored multiplication. Not stored —
   * it is here so a test can assert the residual rule fired where it was
   * meant to, rather than inferring it from an amount. */
  emptiedLayer: boolean;
}

export interface ConsumptionPlan {
  consumptions: PlannedConsumption[];
  /** The cost of goods sold this consumption produces — the sum of the
   * lines above, never computed any other way. */
  totalCost: Prisma.Decimal;
  /** How much was actually taken. Equals the quantity asked for unless
   * there was not enough stock. */
  quantityConsumed: Prisma.Decimal;
  /** How much of the request could NOT be satisfied. Zero on the normal
   * path; positive means the caller asked to sell stock that is not there,
   * which IE-09 blocks. */
  shortfall: Prisma.Decimal;
}

export interface PlanConsumptionOptions {
  /** SPECIFIC only: the exact units being sold, by serial number, in the
   * order the caller listed them. */
  serialNumbers?: string[];
}

/** Raised when a caller asks for specific identification without naming the
 * units. Not an `AppError`: no user input reaches this function without the
 * service having already validated it, so this firing is a programming
 * mistake, and a developer message is the right message. */
export class SpecificIdentificationRequiresSerialsError extends Error {
  constructor() {
    super(
      'Specific identification needs the serial numbers of the units being sold. ' +
        'The service layer must collect them before costing a movement.',
    );
    this.name = 'SpecificIdentificationRequiresSerialsError';
  }
}

/** Oldest first, as a total order: arrival date, then insertion, then id. */
function chronologically(a: CostLayerInput, b: CostLayerInput): number {
  const byAcquired = a.acquiredAt.getTime() - b.acquiredAt.getTime();
  if (byAcquired !== 0) return byAcquired;
  const byCreated = a.createdAt.getTime() - b.createdAt.getTime();
  if (byCreated !== 0) return byCreated;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * The order a method consumes layers in — the ONLY thing that differs
 * between FIFO, LIFO and weighted average once the layers exist.
 *
 * Weighted average orders chronologically and it does not matter that it
 * does: `rebaseToMovingAverage` leaves a product with exactly ONE open
 * layer, so there is nothing to choose between. Ordering it anyway means
 * the function still behaves sensibly on a product whose layers were built
 * before the method was switched to average, rather than depending on an
 * invariant that a settings change can break.
 */
function orderLayers(method: CostingMethod, layers: CostLayerInput[]): CostLayerInput[] {
  const chronological = [...layers].sort(chronologically);
  return method === 'LIFO' ? chronological.reverse() : chronological;
}

/**
 * Which layers a sale of `quantity` units consumes, and what it costs
 * (IE-04, F-15, F-16, F-18).
 *
 * Takes no view on whether a shortfall is allowed — it reports one and the
 * service decides, because "can this business sell stock it does not have"
 * is a business rule (IE-09) and this file holds none.
 */
export function planConsumption(
  method: CostingMethod,
  layers: CostLayerInput[],
  quantity: Prisma.Decimal | string | number,
  options: PlanConsumptionOptions = {},
): ConsumptionPlan {
  const requested = toDecimal(quantity);
  if (requested.lessThanOrEqualTo(ZERO)) {
    return {
      consumptions: [],
      totalCost: ZERO,
      quantityConsumed: ZERO,
      shortfall: ZERO,
    };
  }

  const candidates =
    method === 'SPECIFIC'
      ? selectBySerial(layers, options.serialNumbers)
      : orderLayers(method, layers).filter((layer) => layer.quantityRemaining.greaterThan(ZERO));

  const consumptions: PlannedConsumption[] = [];
  let remaining = requested;
  let totalCost = ZERO;

  for (const layer of candidates) {
    if (remaining.lessThanOrEqualTo(ZERO)) break;
    if (layer.quantityRemaining.lessThanOrEqualTo(ZERO)) continue;

    const take = Decimal.min(remaining, layer.quantityRemaining);
    const emptiedLayer = take.equals(layer.quantityRemaining);

    // THE RESIDUAL RULE. See this file's header: the last unit out of a
    // layer carries whatever the flooring left behind, so a layer's
    // consumptions sum to its cost exactly and nothing is lost.
    const cost = emptiedLayer
      ? layer.costRemaining
      : Decimal.min(floorMoney(take.times(layer.unitCost)), layer.costRemaining);

    consumptions.push({
      layerId: layer.id,
      quantityConsumed: take,
      unitCost: layer.unitCost,
      totalCost: cost,
      emptiedLayer,
    });

    totalCost = totalCost.plus(cost);
    remaining = remaining.minus(take);
  }

  return {
    consumptions,
    totalCost,
    quantityConsumed: requested.minus(remaining),
    shortfall: Decimal.max(remaining, ZERO),
  };
}

/**
 * Specific identification: the caller names the units, so there is no
 * cost-flow ASSUMPTION at all — each unit costs what it actually cost.
 *
 * A serial that matches no open layer is silently absent from the result,
 * which surfaces as a shortfall rather than as a thrown error. That is the
 * same treatment "not enough stock" gets, and for the same reason: the
 * service owns what to say about it, and it needs the whole picture (how
 * many units are missing) rather than the first one.
 */
function selectBySerial(layers: CostLayerInput[], serialNumbers?: string[]): CostLayerInput[] {
  if (!serialNumbers || serialNumbers.length === 0) {
    throw new SpecificIdentificationRequiresSerialsError();
  }
  const open = new Map(
    layers
      .filter((layer) => layer.quantityRemaining.greaterThan(ZERO) && layer.serialNumber !== null)
      .map((layer) => [layer.serialNumber as string, layer]),
  );
  const selected: CostLayerInput[] = [];
  for (const serial of serialNumbers) {
    const layer = open.get(serial);
    if (layer) {
      selected.push(layer);
      // One serial, one unit, one layer — a serial cannot be sold twice
      // inside one movement.
      open.delete(serial);
    }
  }
  return selected;
}

/** What a set of layers is worth right now — the sum of what is left in
 * each (IE-10). One line, and it is the whole of INV-11's register side. */
export function valueOfLayers(layers: Pick<CostLayerInput, 'costRemaining'>[]): Prisma.Decimal {
  return layers.reduce((total, layer) => total.plus(layer.costRemaining), ZERO);
}

/** How many units are on hand across a set of layers. */
export function quantityOnHand(
  layers: Pick<CostLayerInput, 'quantityRemaining'>[],
): Prisma.Decimal {
  return layers.reduce((total, layer) => total.plus(layer.quantityRemaining), ZERO);
}

export interface MovingAverageResult {
  quantity: Prisma.Decimal;
  /** The money on hand after the purchase — exact, 2dp, and the
   * authoritative figure. */
  totalCost: Prisma.Decimal;
  /** F-17a, at 6dp. A DERIVED figure, not the authoritative one: it exists
   * to price a partial sale, and the exact money is `totalCost`. */
  unitCost: Prisma.Decimal;
}

/**
 * Moving average, recomputed on each purchase (IE-05, F-17a):
 *
 *     new unit cost = (value on hand before + purchase cost)
 *                     ÷ (units on hand before + units purchased)
 *
 * The result replaces every open layer with ONE synthetic layer, which is
 * TRD §5.4's own description of the method ("single synthetic layer,
 * recomputed on each purchase in perpetual mode").
 *
 * ── Why the layers really are collapsed, and what it costs ─────────────
 *
 * Keeping the purchase layers and merely averaging across them at sale time
 * does not work, and the reason is worth stating because it looks like it
 * should. Under that scheme the sale is priced at the average but the
 * layers are consumed in some order at their own costs, so what remains is
 * valued at the surviving layers' costs — which is not the average, and not
 * what the method says ending inventory is (F-19). The Balance Sheet and
 * the Income Statement would then be using two different unit costs for the
 * same goods.
 *
 * The price of collapsing is real and is stated rather than hidden: after a
 * purchase, the identity of the earlier purchases is gone from the layer
 * table. It is NOT gone from the record — `inventory_movements` keeps every
 * purchase at its own cost forever, which is where the average came from —
 * but a `LayerConsumption` under this method traces to the synthetic layer
 * rather than to a specific supplier delivery. That is not a shortcoming of
 * the implementation; it is what averaging MEANS. A business that needs
 * unit-by-unit traceability wants FIFO or specific identification, and that
 * is one of the things FR-93's comparison exists to show them.
 */
export function rebaseToMovingAverage(
  openLayers: Pick<CostLayerInput, 'quantityRemaining' | 'costRemaining'>[],
  purchasedQuantity: Prisma.Decimal | string | number,
  purchaseCost: Prisma.Decimal | string | number,
): MovingAverageResult {
  const quantity = quantityOnHand(openLayers).plus(toDecimal(purchasedQuantity));
  const totalCost = valueOfLayers(openLayers).plus(toDecimal(purchaseCost));

  return {
    quantity,
    totalCost,
    // A purchase that leaves nothing on hand is only reachable through a
    // zero-quantity purchase, which the service rejects before it gets
    // here. Guarded anyway: division by zero would produce a NaN that
    // flows into a stored column.
    unitCost: quantity.isZero() ? ZERO : floorUnitCost(totalCost.dividedBy(quantity)),
  };
}

/**
 * The unit cost of a purchase — `total ÷ quantity` at 6dp.
 *
 * Separate from the money it came from on purpose: `totalCost` is what was
 * paid and is exact; this is a derived rate used to price a partial sale
 * out of the layer.
 */
export function unitCostOf(
  totalCost: Prisma.Decimal | string | number,
  quantity: Prisma.Decimal | string | number,
): Prisma.Decimal {
  const qty = toDecimal(quantity);
  if (qty.isZero()) return ZERO;
  return floorUnitCost(toDecimal(totalCost).dividedBy(qty));
}

/**
 * The plain-language name of a method, for anything a founder reads.
 *
 * Lives here rather than in the web app because the API's own error copy
 * needs it too, and two spellings of "oldest stock is sold first" is one
 * spelling too many.
 */
export const COSTING_METHOD_DESCRIPTION: Record<CostingMethod, string> = {
  FIFO: 'the oldest stock is sold first',
  LIFO: 'the newest stock is sold first',
  WEIGHTED_AVERAGE: 'every unit costs the average of what you paid',
  SPECIFIC: 'each item is costed at what that exact item cost',
};

/**
 * IFRS prohibits LIFO, and Bangladesh follows IFRS (IE-12). The method is
 * implemented because the source book covers it and a comparison without it
 * is not a comparison; the warning exists because the deployment reality
 * requires it. Returned rather than thrown — this is a caution at the point
 * of choosing, never a refusal.
 */
export function costingMethodCaution(method: CostingMethod): string | null {
  if (method !== 'LIFO') return null;
  return (
    'Most of the world, including Bangladesh, does not accept this method for published ' +
    'accounts. It is offered so you can see what it would do to your figures. If an outside ' +
    'accountant or a bank will read these books, choose one of the others.'
  );
}

function toDecimal(value: Prisma.Decimal | string | number): Prisma.Decimal {
  return value instanceof Decimal ? value : new Decimal(value);
}

/** Money, floored to the paisa — never rounded up. See the header. */
function floorMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(MONEY_DP, Decimal.ROUND_FLOOR);
}

function floorUnitCost(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(UNIT_COST_DP, Decimal.ROUND_FLOOR);
}

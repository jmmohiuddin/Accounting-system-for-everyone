import { Prisma } from '@prisma/client';

const { Decimal } = Prisma;

/**
 * ═══════════════════════════════════════════════════════════════════════
 * The periodic COGS worksheet (FR-101, FR-102, TR-INV-04, IE-06, IE-07)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A pure function. Every term of
 *
 *     COGS = Beginning Inventory + Net Purchases − Ending Inventory      (F-13)
 *     Net Purchases = Purchases − Returns − Discounts + Freight-In       (F-13a)
 *     Goods Available for Sale = Beginning Inventory + Net Purchases     (F-14)
 *
 * is computed here and returned, so FR-101's term-by-term display is a
 * RENDERING of what the engine actually did rather than the same sum done
 * twice — once by the engine and once by a screen, in two places that can
 * drift. TR-INV-04 requires exactly this.
 *
 * ── Why net purchases, and why that is a correction ────────────────────
 *
 * Document 1 §8 records F-13 as one of three accounting errors found and
 * fixed before release: an earlier draft computed periodic COGS on GROSS
 * purchases while §3.4 was already creating returns, discounts and freight
 * accounts. That version would have overstated COGS by every purchase
 * return and every supplier discount, and understated it by every delivery
 * charge. Both directions, on every retail business, forever.
 *
 * ── Why Goods Available for Sale is its own line ───────────────────────
 *
 * AC-142 and IE-07: it is "the intermediate term that makes the equation
 * legible". Beginning plus purchases is everything the shop COULD have
 * sold; what is left on the shelf did not sell; the difference did. Shown
 * as a subtotal, a founder can follow that sentence. Shown as one long
 * formula, they can only trust it, and this product's whole claim is that
 * it does not ask to be trusted.
 *
 * ── What this worksheet cannot tell you, and says so ───────────────────
 *
 * AC-143: the equation SILENTLY ABSORBS shrinkage. Goods that were stolen,
 * broke, or walked out are not on the shelf at count time, so they are not
 * in ending inventory, so they land in COGS indistinguishable from goods
 * that were actually sold. A periodic system structurally cannot separate
 * the two — no amount of care in this file changes that — so the worksheet
 * carries the statement rather than implying a precision it does not have.
 * That sentence is `SHRINKAGE_NOTE` below, and it is returned as data so
 * the screen cannot forget to show it.
 */

/** One line of the worksheet, ready to display in order (FR-101). */
export interface WorksheetTerm {
  /** Stable key so a screen can style a subtotal without matching prose. */
  key:
    | 'BEGINNING_INVENTORY'
    | 'PURCHASES'
    | 'PURCHASE_RETURNS'
    | 'PURCHASE_DISCOUNTS'
    | 'FREIGHT_IN'
    | 'NET_PURCHASES'
    | 'GOODS_AVAILABLE_FOR_SALE'
    | 'ENDING_INVENTORY'
    | 'COST_OF_GOODS_SOLD';
  label: string;
  amount: Prisma.Decimal;
  /** How this term enters the arithmetic. A screen renders returns and
   * discounts with a minus sign because they SUBTRACT, and getting that
   * backwards is the single easiest way to make a correct worksheet look
   * wrong. */
  sign: 'ADD' | 'SUBTRACT' | 'SUBTOTAL' | 'RESULT';
}

export interface CogsWorksheetInput {
  periodStart: Date;
  periodEnd: Date;
  /** What the books said inventory was worth the day the period opened. */
  beginningInventory: Prisma.Decimal | string | number;
  /** The period's movement on each of the four temporary accounts, read
   * from the ledger — never from the purchase records, which is the whole
   * point of the periodic system. */
  purchases: Prisma.Decimal | string | number;
  purchaseReturns: Prisma.Decimal | string | number;
  purchaseDiscounts: Prisma.Decimal | string | number;
  freightIn: Prisma.Decimal | string | number;
  /** From the physical count (FR-96). There is no other source: in a
   * periodic system nothing knows what is on the shelf until somebody
   * looks. */
  endingInventory: Prisma.Decimal | string | number;
  /** The count this ending figure came from, or null when none has been
   * taken — in which case the worksheet is a DRAFT and says so. */
  stockCountId: string | null;
}

export interface CogsWorksheet {
  periodStart: Date;
  periodEnd: Date;

  beginningInventory: Prisma.Decimal;
  purchases: Prisma.Decimal;
  purchaseReturns: Prisma.Decimal;
  purchaseDiscounts: Prisma.Decimal;
  freightIn: Prisma.Decimal;
  /** F-13a. */
  netPurchases: Prisma.Decimal;
  /** F-14, AC-142 — the term that makes the equation legible. */
  goodsAvailableForSale: Prisma.Decimal;
  endingInventory: Prisma.Decimal;
  /** F-13. The balancing figure of the closing entry, and the figure that
   * reaches Gross Profit (AC-134). */
  costOfGoodsSold: Prisma.Decimal;

  stockCountId: string | null;
  /** False when no count backs the ending figure. A worksheet in this
   * state can be LOOKED AT and must not be recorded — the ending
   * inventory would be a guess, and COGS is the balancing figure, so the
   * guess would land in profit. */
  countedEndingInventory: boolean;

  /** Ready to display, in order (FR-101, FR-102). */
  terms: WorksheetTerm[];
  /** AC-143, always present. */
  shrinkageNote: string;
}

export const SHRINKAGE_NOTE =
  'This way of working out cost of sales assumes everything you no longer have was sold. ' +
  'Anything stolen, broken or lost is inside this figure and cannot be separated from it. ' +
  'Keeping a running count of every item is the only way to measure that loss on its own.';

export function buildCogsWorksheet(input: CogsWorksheetInput): CogsWorksheet {
  const beginningInventory = toDecimal(input.beginningInventory);
  const purchases = toDecimal(input.purchases);
  const purchaseReturns = toDecimal(input.purchaseReturns);
  const purchaseDiscounts = toDecimal(input.purchaseDiscounts);
  const freightIn = toDecimal(input.freightIn);
  const endingInventory = toDecimal(input.endingInventory);

  const netPurchases = purchases.minus(purchaseReturns).minus(purchaseDiscounts).plus(freightIn);
  const goodsAvailableForSale = beginningInventory.plus(netPurchases);
  const costOfGoodsSold = goodsAvailableForSale.minus(endingInventory);

  return {
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    beginningInventory,
    purchases,
    purchaseReturns,
    purchaseDiscounts,
    freightIn,
    netPurchases,
    goodsAvailableForSale,
    endingInventory,
    costOfGoodsSold,
    stockCountId: input.stockCountId,
    countedEndingInventory: input.stockCountId !== null,
    terms: [
      {
        key: 'BEGINNING_INVENTORY',
        label: 'Stock you started the period with',
        amount: beginningInventory,
        sign: 'ADD',
      },
      { key: 'PURCHASES', label: 'Stock you bought', amount: purchases, sign: 'ADD' },
      {
        key: 'PURCHASE_RETURNS',
        label: 'Stock you sent back',
        amount: purchaseReturns,
        sign: 'SUBTRACT',
      },
      {
        key: 'PURCHASE_DISCOUNTS',
        label: 'Discounts your suppliers gave you',
        amount: purchaseDiscounts,
        sign: 'SUBTRACT',
      },
      {
        key: 'FREIGHT_IN',
        label: 'What it cost to get the stock to you',
        amount: freightIn,
        sign: 'ADD',
      },
      { key: 'NET_PURCHASES', label: 'Stock bought, net', amount: netPurchases, sign: 'SUBTOTAL' },
      {
        key: 'GOODS_AVAILABLE_FOR_SALE',
        label: 'Everything you could have sold',
        amount: goodsAvailableForSale,
        sign: 'SUBTOTAL',
      },
      {
        key: 'ENDING_INVENTORY',
        label: 'Stock still on the shelf, counted',
        amount: endingInventory,
        sign: 'SUBTRACT',
      },
      {
        key: 'COST_OF_GOODS_SOLD',
        label: 'What the stock you sold cost you',
        amount: costOfGoodsSold,
        sign: 'RESULT',
      },
    ],
    shrinkageNote: SHRINKAGE_NOTE,
  };
}

/**
 * One line of the period-end closing entry, before account resolution.
 *
 * The engine turns these into journal lines by looking each role up; they
 * are produced here, beside the arithmetic they come from, so the entry and
 * the worksheet can never disagree about a figure.
 */
export interface WorksheetEntryLine {
  role:
    | 'INVENTORY'
    | 'PURCHASE_RETURNS'
    | 'PURCHASE_DISCOUNTS'
    | 'COST_OF_GOODS_SOLD'
    | 'PURCHASES'
    | 'FREIGHT_IN';
  side: 'DEBIT' | 'CREDIT';
  amount: Prisma.Decimal;
}

/**
 * The seven-line periodic closing entry, verbatim from Document 1 §3.5.
 *
 * ── Why seven lines and not two ────────────────────────────────────────
 *
 * Document 1 §8 records this as an accounting error found and corrected
 * before release. An earlier draft of that catalogue showed a two-line
 * entry — charge Cost of Goods Sold, reduce Inventory — and it was wrong
 * twice over:
 *
 *   1. It never cleared Purchases, Purchase Returns, Purchase Discounts or
 *      Freight-In. Those are TEMPORARY accounts that accumulate all period.
 *      Left uncleared, Purchases and Freight-In sit on the books beside
 *      Cost of Goods Sold as balances of their own, counting the same cost
 *      twice.
 *   2. It moved Inventory in the wrong direction whenever stock GREW over
 *      the period. Inventory is charged for the ENDING figure and reduced
 *      by the BEGINNING one; when the shop holds more stock at the end than
 *      it started with, the net movement on Inventory is an increase.
 *
 * Both lines on Inventory are emitted rather than netted, because the
 * worksheet displays both terms and an entry that showed one net figure
 * would be a third place the same arithmetic lives.
 *
 * ── Why zero lines are dropped ─────────────────────────────────────────
 *
 * A business with no purchase returns has a 0.00 term, and a zero line is
 * rejected by the posting gateway (V-02) — rightly, since it records
 * nothing. The TERM is still shown on the worksheet as 0.00, because "we
 * had none" is information; the LINE is not written, because an entry line
 * that moves nothing is not.
 *
 * The result is guaranteed balanced by construction, and the proof is the
 * equation itself:
 *
 *     debits  = Ending + Returns + Discounts + COGS
 *     credits = Beginning + Purchases + Freight-In
 *
 * and COGS is defined as
 *     Beginning + Purchases − Returns − Discounts + Freight-In − Ending
 *
 * so debits
 *     = Ending + Returns + Discounts
 *       + (Beginning + Purchases − Returns − Discounts + Freight-In − Ending)
 *     = Beginning + Purchases + Freight-In
 *     = credits.
 *
 * Nothing in the code enforces that; the arithmetic does. Trigger 1 checks
 * it anyway at commit, which is the point of having both.
 */
export function periodicClosingEntryLines(worksheet: CogsWorksheet): WorksheetEntryLine[] {
  const lines: WorksheetEntryLine[] = [
    { role: 'INVENTORY', side: 'DEBIT', amount: worksheet.endingInventory },
    { role: 'PURCHASE_RETURNS', side: 'DEBIT', amount: worksheet.purchaseReturns },
    { role: 'PURCHASE_DISCOUNTS', side: 'DEBIT', amount: worksheet.purchaseDiscounts },
    { role: 'COST_OF_GOODS_SOLD', side: 'DEBIT', amount: worksheet.costOfGoodsSold },
    { role: 'INVENTORY', side: 'CREDIT', amount: worksheet.beginningInventory },
    { role: 'PURCHASES', side: 'CREDIT', amount: worksheet.purchases },
    { role: 'FREIGHT_IN', side: 'CREDIT', amount: worksheet.freightIn },
  ];
  return lines.filter((line) => !line.amount.isZero());
}

function toDecimal(value: Prisma.Decimal | string | number): Prisma.Decimal {
  return value instanceof Decimal ? value : new Decimal(value);
}

import { Prisma, type AccountRole } from '@prisma/client';
import type { BasisTreatment, SettlementRecognition } from './types.js';

/**
 * The cash-basis lens, as pure arithmetic — no database, no repository, no
 * clock. Same reason `closing-entries.ts` and `fiscal-year.ts` are pure: the
 * rules that decide which taka appears on which basis are worth testing
 * directly against hand-written figures, and a lens that is a pure function
 * cannot produce a different answer on a Tuesday.
 */

const ZERO = new Prisma.Decimal(0);

/**
 * ══ THE TREATMENT TABLE ═══════════════════════════════════════════════
 *
 * Every `sourceType` the codebase writes, and what a cash basis does with
 * the entry carrying it. Exhaustive by test, not by inspection.
 *
 * A `sourceType` of NULL means an entry from a path that predates the
 * provenance columns, or a hand-written one. Those are RETAINED — see
 * `treatmentOf` for why that default is the safe one and not merely the
 * convenient one.
 */
export const BASIS_TREATMENTS: Readonly<Record<string, BasisTreatment>> = {
  // ── Recognition without cash: removed ──────────────────────────────
  // An invoice issued is revenue earned and no money received; a bill
  // recorded is expense incurred and nothing paid. These four are the
  // accrual basis itself, and removing them is what "cash basis" means.
  INVOICE: 'RECOGNITION',
  BILL: 'RECOGNITION',
  CREDIT_NOTE: 'RECOGNITION',
  // FR-87's payables twin of CREDIT_NOTE, and classified identically for
  // the identical reason: a vendor credit note debits Accounts Payable and
  // credits a contra-expense account, so it changes what is OWED with no
  // money moving. Under cash basis nothing happened.
  VENDOR_CREDIT_NOTE: 'RECOGNITION',
  ACCRUAL_MIGRATION: 'RECOGNITION',

  // The Adjustment Engine's recognitions (TR-ADJ-02). Every one of them
  // moves revenue or expense into a period BECAUSE OF TIME PASSING, which is
  // the definition of an accrual and the opposite of a cash event.
  'adjustment-schedule': 'RECOGNITION',
  'prepaid-item': 'RECOGNITION',
  'deferred-revenue-item': 'RECOGNITION',
  'accrued-expense': 'RECOGNITION',
  'accrued-revenue': 'RECOGNITION',

  // ── Cash moving against a recognition: removed, then added back ────
  RECEIPT: 'SETTLEMENT',
  PAYMENT: 'SETTLEMENT',

  // ── Already cash-timed: untouched ─────────────────────────────────
  //
  // These four are the reason a cash basis is a FILTER and not a rebuild.
  // An office expense, a money deposit and an opening balance were recorded
  // at the moment the money moved, so both bases already agree about them
  // and the lens has nothing to do.
  OPENING_BALANCE: 'RETAIN',
  ASSET: 'RETAIN',
  LOAN: 'RETAIN',

  // The accrual settlements. RETAINED rather than treated as settlements,
  // and this is the one entry in the table that is a deliberate limitation
  // rather than a rule: paying an accrued expense debits the accrued
  // LIABILITY and credits cash, so retaining it contributes nothing to
  // expense, and the recognition it settles was already removed above. Cash
  // basis therefore UNDERSTATES by these amounts, which `notYetReTimed`
  // reports as its own figure rather than burying. TR-RPT-03 names exactly
  // two settlement kinds — a receipt and a payment — and this build
  // implements exactly those; re-timing an accrued settlement needs the
  // accrual's own recognition accounts, which is a further slice.
  'accrued-expense-settlement': 'RETAIN',
  'accrued-revenue-collection': 'RETAIN',

  // The close and its reversals. RETAINED, and it costs nothing: closing
  // entries touch only temporary accounts and equity, and the Income
  // Statement reads the temporary accounts' MOVEMENT over a period, which
  // the close zeroes on both bases identically. Excluding them would make a
  // cash-basis Income Statement for a closed period disagree with an accrual
  // one about a figure the close did not change.
  'close-run': 'RETAIN',
  'close-run-reopen': 'RETAIN',

  // FR-145. A prior-period adjustment is a deliberate correction the founder
  // entered in the current period; it is not a recognition the accrual basis
  // invented, and no cash settles it later. Both bases report it where it
  // was entered.
  'prior-period-adjustment': 'RETAIN',

  // FR-200. Every entry the CSV importer posts — a historical transaction,
  // or an opening position brought across from the business's previous
  // records.
  //
  // RETAINED, and it belongs with `OPENING_BALANCE` above for the same
  // reason. TR-RPT-03's own category table settles it: "cash sales and cash
  // expenses recorded without an invoice or bill — included at their own
  // date; they are already cash." An imported row carries the date the thing
  // happened and states its own two sides, and the importer creates no
  // invoice or bill for a later receipt to settle. There is nothing for the
  // lens to re-time.
  //
  // Not a SETTLEMENT, deliberately: a settlement is removed and then added
  // back against the accounts its RECOGNITION used, and an imported row has
  // no recognition anywhere in this system — that happened in whatever
  // software the file came out of. Treating it as one would remove the row
  // and add nothing back, losing it from the cash view entirely.
  //
  // The limitation, named rather than left to be discovered: a file that
  // imports BOTH an invoice-shaped entry and the receipt that settled it, as
  // two ordinary transactions, counts the income twice on a cash basis —
  // neither carries the stamp that would make the pair recognisable. The
  // importer creates no invoices, so it cannot stamp them; a business
  // bringing across unpaid invoices should import its invoice register when
  // one exists rather than model it as two journal entries.
  IMPORT: 'RETAIN',
};

/**
 * Roles whose expense NEVER involves cash — TR-RPT-03's first category, in
 * as many words: "Depreciation and amortization. Excluded entirely. No cash
 * ever moves."
 *
 * Expressed as ROLES, never as codes (R-11), and applied at the ACCOUNT
 * level rather than through the treatment table, because these entries are
 * `sourceType: 'ASSET'` — the same provenance an asset PURCHASE carries, and
 * a purchase is a real cash event. The distinction that matters is which
 * account was hit, not which subsystem posted it.
 *
 * This is the one place the report lens and the migration's validation gate
 * deliberately DIVERGE. The gate's lens retains depreciation, on purpose and
 * correctly: its claim is that converting the books reproduces what the OLD
 * SYSTEM published, and the old system posted depreciation. TR-RPT-03's
 * claim is different — what a cash basis MEANS — and on that question
 * depreciation is not a cash expense. Two questions, two answers; forcing
 * either to serve the other would break the gate or misreport the basis.
 */
export const NON_CASH_EXPENSE_ROLES: ReadonlySet<AccountRole> = new Set<AccountRole>([
  'DEPRECIATION_EXPENSE',
  'AMORTIZATION_EXPENSE',
]);

/**
 * What the cash basis does with an entry carrying this `sourceType`.
 *
 * An UNRECOGNISED or absent sourceType is RETAINED, and the default is
 * chosen on which way it fails. Retaining an entry the cash basis should
 * have removed overstates a figure VISIBLY — it appears on the statement,
 * next to the accrual column, and a reader comparing the two sees it.
 * Removing an entry that should have been kept makes money disappear from a
 * report with nothing to point at. Between a wrong number you can see and a
 * missing number you cannot, the first is the safer failure, and INV-18 is
 * the check that finds it.
 */
export function treatmentOf(sourceType: string | null): BasisTreatment {
  if (sourceType === null) return 'RETAIN';
  return BASIS_TREATMENTS[sourceType] ?? 'RETAIN';
}

/** The source types whose entries a cash-basis read must not see. Both
 * removed classes: a recognition contributes revenue or expense that no cash
 * backs, and a settlement is re-added by `addBacksFor` at its own date —
 * excluding it first is what makes double-counting structurally impossible
 * rather than merely avoided. */
export function excludedSourceTypes(): string[] {
  return Object.keys(BASIS_TREATMENTS).filter((key) => treatmentOf(key) !== 'RETAIN');
}

/** The source types removed as recognitions and never re-timed by this
 * build — the figure `notYetReTimed` reports. */
export function notReTimedSourceTypes(): string[] {
  return ['accrued-expense', 'accrued-revenue'];
}

/**
 * Splits `total` across `weights` in proportion to them, exactly.
 *
 * Every share is floored to the paisa and the whole residual is placed on
 * the LARGEST weight — the same "round down, then place the remainder
 * somewhere deliberate" discipline as `adjustment-service/rounding.ts` and
 * `loan-service/schedule.ts`, never allowed to float.
 *
 * WHY THE LARGEST, specifically: the residual is at most one paisa short of
 * the number of shares, so placing it on the biggest share moves that share
 * by the smallest possible fraction of itself. Placing it on the first would
 * make the answer depend on the order the recognition's lines happen to come
 * back from the database, which is not a property a financial figure may
 * have.
 *
 * The parts sum to `total` EXACTLY, which is the property that matters:
 * this is a presentation split of a figure the migration gate already
 * proved, and a split that did not sum back would make the cash-basis
 * Income Statement disagree with its own total.
 */
export function allocateProportionally(
  total: Prisma.Decimal,
  weights: { accountId: string; amount: Prisma.Decimal }[],
): Map<string, Prisma.Decimal> {
  const shares = new Map<string, Prisma.Decimal>();
  if (weights.length === 0 || total.isZero()) return shares;

  const weightTotal = weights.reduce((sum, weight) => sum.plus(weight.amount), ZERO);
  if (weightTotal.isZero()) return shares;

  // One weight is the overwhelmingly common case — an invoice with a single
  // revenue account, a bill with its one category account — and it is worth
  // short-circuiting not for speed but because it makes the exactness
  // obvious: there is nothing to round.
  if (weights.length === 1) {
    shares.set(weights[0]!.accountId, total);
    return shares;
  }

  let allocated = ZERO;
  let largest = weights[0]!;
  for (const weight of weights) {
    const share = total
      .times(weight.amount)
      .dividedBy(weightTotal)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_FLOOR);
    shares.set(weight.accountId, (shares.get(weight.accountId) ?? ZERO).plus(share));
    allocated = allocated.plus(share);
    if (weight.amount.greaterThan(largest.amount)) largest = weight;
  }

  const residual = total.minus(allocated);
  if (!residual.isZero()) {
    shares.set(largest.accountId, (shares.get(largest.accountId) ?? ZERO).plus(residual));
  }
  return shares;
}

export interface AddBackResult {
  byAccountId: Map<string, Prisma.Decimal>;
  /** Settlement money whose recognition posted no revenue or expense line at
   * all, so there was no account to attribute it to. */
  unattributed: Prisma.Decimal;
  revenueAddedBack: Prisma.Decimal;
  expenseAddedBack: Prisma.Decimal;
}

/**
 * The add-back: every settlement in the period, posted against the accounts
 * its recognition used.
 *
 * Both families accumulate in their own NATURAL direction — revenue
 * positive for revenue received, expense positive for expense paid — which
 * is the same normal-balance direction every figure on a statement is
 * already in, so a builder adds these to a filtered movement without
 * converting anything.
 */
export function addBacksFor(settlements: readonly SettlementRecognition[]): AddBackResult {
  const byAccountId = new Map<string, Prisma.Decimal>();
  let unattributed = ZERO;
  let revenueAddedBack = ZERO;
  let expenseAddedBack = ZERO;

  for (const settlement of settlements) {
    if (settlement.cashAmount.isZero()) continue;
    // ONLY a settlement the filter also removed. See `SettlementRecognition.
    // sourceType`: an entry the filter keeps has already contributed its own
    // revenue or expense at its own date — a pre-migration receipt posted
    // straight to a revenue account is the real case — and adding its amount
    // back would report the same money twice.
    if (treatmentOf(settlement.sourceType) !== 'SETTLEMENT') continue;

    if (settlement.recognitionWeights.length === 0) {
      unattributed = unattributed.plus(settlement.cashAmount);
      continue;
    }

    for (const [accountId, share] of allocateProportionally(
      settlement.cashAmount,
      settlement.recognitionWeights,
    )) {
      byAccountId.set(accountId, (byAccountId.get(accountId) ?? ZERO).plus(share));
    }

    if (settlement.kind === 'RECEIPT') {
      revenueAddedBack = revenueAddedBack.plus(settlement.cashAmount);
    } else {
      expenseAddedBack = expenseAddedBack.plus(settlement.cashAmount);
    }
  }

  return { byAccountId, unattributed, revenueAddedBack, expenseAddedBack };
}

// ── What the statement says about itself (FR-155) ────────────────────────

export const ACCRUAL_BASIS_NOTE =
  'Accrual basis — revenue is reported when it is earned and expenses when they are ' +
  'incurred, whether or not the money has moved. This is the basis the books are kept on, ' +
  'and the one every balance in this system is derived from.';

export const CASH_BASIS_NOTE =
  'Cash basis — revenue is reported only to the extent it was actually received in this ' +
  'period, and expenses only to the extent they were actually paid. Invoices raised but not ' +
  'yet collected, and bills recorded but not yet paid, are left out; money received or paid ' +
  'in this period for work recorded in another one is brought in. Depreciation is left out ' +
  'entirely, because no money moves for it. This is a view over the same books, filtered — ' +
  'not a second set of records.';

export const CASH_BASIS_NO_GROSS_PROFIT_NOTE =
  'There is no gross profit line on a cash basis, and that is not an omission. Gross profit is ' +
  'sales less the cost of the goods that were sold — a matching of one to the other that only ' +
  'means anything once both are counted in the same period, which is what counting by work ' +
  'done achieves and counting by money moved does not. A gross profit worked out from money ' +
  'received against money paid would be a number with no meaning, so this statement shows none ' +
  'rather than showing a wrong one.';

export const CASH_BASIS_OWNER_MOVEMENTS_NOTE =
  'Money the owners put in or took out, and loans taken or repaid, are absent here — and they ' +
  'are absent from the other way of counting too. They move money without being income or a ' +
  'cost, so they belong on the Cash Flow Statement and on no Income Statement at all. Leaving ' +
  'them out is the same decision either way, not something this filter did.';

export function basisNoteFor(basis: 'ACCRUAL' | 'CASH'): string {
  return basis === 'CASH' ? CASH_BASIS_NOTE : ACCRUAL_BASIS_NOTE;
}

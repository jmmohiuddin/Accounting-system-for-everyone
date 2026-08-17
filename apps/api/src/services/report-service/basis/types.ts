import type { Prisma } from '@prisma/client';
import type { StatementPeriod } from '../statement-data.js';

/**
 * The cash/accrual basis lens (FR-155, FR-156, TR-RPT-03, INV-18).
 *
 * ── What a basis IS, here ───────────────────────────────────────────────
 *
 * TR-RPT-03 is explicit that cash-basis reporting is "a FILTER OVER ACCRUAL
 * DATA, not a separate ledger: revenue is included to the extent settled by
 * a receipt within the period; expense to the extent settled by a payment".
 * Everything in this folder is built to that sentence and to nothing else.
 * There is no second ledger, no shadow balance, and no figure computed from
 * anything but the journal lines the accrual statements read.
 *
 * ── The three treatments ────────────────────────────────────────────────
 *
 * Every journal entry belongs to exactly one of three classes under a cash
 * basis, decided by its `sourceType` — the provenance stamp FR-46 already
 * requires every entry to carry:
 *
 *   RETAIN      The entry was already cash-timed. Office expenses, money
 *               deposits, opening balances, manual entries. Cash basis and
 *               accrual basis agree about it completely, so it passes
 *               through untouched.
 *
 *   RECOGNITION The entry recognises revenue or expense WITHOUT cash moving
 *               — an invoice issued, a bill recorded, a credit note, a
 *               prepaid release, a deferred-revenue recognition. Removed.
 *
 *   SETTLEMENT  The entry is cash moving against a recognition — a receipt,
 *               a payment. Under accrual it recognises nothing at all (it
 *               debits Bank and credits Accounts Receivable), so removing it
 *               removes nothing; its whole contribution is the ADD-BACK,
 *               posted against the accounts the recognition it settles used,
 *               at the date the cash actually moved.
 *
 * The classification is a TABLE, not a chain of conditionals, and it is
 * exhaustive by test (`cash-basis-lens.pure.test.ts` scans the source for
 * every `sourceType` literal the codebase writes and fails on one this table
 * does not classify). A new posting path that forgets its treatment would
 * otherwise leak accrual recognition into a cash-basis report silently —
 * which is precisely the defect INV-18 exists to catch, and a defect much
 * better caught at build time than by a nightly check.
 */

export type BasisTreatment = 'RETAIN' | 'RECOGNITION' | 'SETTLEMENT';

/**
 * A settlement, reduced to what the lens needs: the cash that moved, and the
 * revenue or expense accounts the recognition it settles had used.
 *
 * `recognitionWeights` comes from the RECOGNITION ENTRY'S OWN LINES, not
 * from the subledger's `revenueAccountId` column. An invoice may carry a
 * different revenue account per line (`client-due.service.ts` resolves a
 * per-line account with the header account as fallback), and the entry it
 * posted is where that resolution already happened. Reading the ledger back
 * means the add-back lands on exactly the accounts the recognition used —
 * never on a second, independently re-derived answer that could differ.
 */
export interface SettlementRecognition {
  kind: 'RECEIPT' | 'PAYMENT';
  settlementEntryId: string;
  /**
   * The settlement entry's own provenance stamp — and the reason this field
   * exists rather than being assumed.
   *
   * The add-back is only safe for a settlement the filter ALSO removed. An
   * entry the filter keeps has already contributed whatever revenue or
   * expense it posted, at its own date, and adding its amount back on top
   * would count the same money twice.
   *
   * That is not hypothetical. Under the OLD cash-basis system a receipt
   * posted `DEBIT Bank / CREDIT Revenue` directly and carried no stamp at
   * all, so it is RETAINED — correctly, it was already cash-timed — and its
   * revenue is already in the figure. `addBacksFor` skips it on exactly this
   * field, which is what makes double-counting structurally impossible
   * rather than merely avoided by care.
   */
  sourceType: string | null;
  /** The date the cash moved. Cash basis reports the amount HERE. */
  entryDate: Date;
  /**
   * How much of the cash is revenue (a receipt) or expense (a payment).
   *
   * For a receipt this is `splitReceiptAmount(...).revenuePortion` — the
   * SAME function the old cash-basis `recordReceipt` used and the same one
   * the migration's validation gate uses. Deliberately not re-derived: the
   * gate's whole claim is that this figure is unchanged, and computing it a
   * second way here would make two roundings agree by luck rather than make
   * one figure right. VAT collected on a client's behalf was never revenue
   * on either basis.
   *
   * For a payment it is the full amount: bills carry no VAT in this build
   * (founder decision 2026-07-23), so there is nothing to split off.
   */
  cashAmount: Prisma.Decimal;
  /** The recognition's own revenue/expense lines, in that family's natural
   * direction, keyed by account. Empty when the recognition never posted —
   * see `unattributed` on the result. */
  recognitionWeights: { accountId: string; amount: Prisma.Decimal }[];
}

/** Everything the cash basis does to one period, ready for a statement
 * builder to apply. */
export interface CashBasisLens {
  /** Per-account cash-timed add-back, in the account's own normal direction.
   * A revenue account's entry is positive for revenue received. */
  addBackByAccountId: ReadonlyMap<string, Prisma.Decimal>;
  /** Settlement money that reached no revenue or expense account, because
   * the recognition it settles never posted one. Reported as its own line
   * and its own note rather than dropped: money that moved and cannot be
   * classified is a fact about the books, and silently losing it would make
   * cash-basis revenue understate by an amount nothing on the page explains. */
  unattributed: Prisma.Decimal;
  /** What the basis change did, in figures, for the statement's own
   * explanation of itself (FR-155: "a one-line explanation of what changed"). */
  adjustments: CashBasisAdjustments;
}

export interface CashBasisAdjustments {
  /** Revenue the accrual basis recognised in this period that the cash basis
   * removed, because no cash had arrived for it. */
  revenueRemoved: Prisma.Decimal;
  /** Revenue the cash basis added, because cash arrived in this period for
   * something recognised in another one (or not yet recognised at all). */
  revenueAddedBack: Prisma.Decimal;
  expenseRemoved: Prisma.Decimal;
  expenseAddedBack: Prisma.Decimal;
  /**
   * Depreciation and amortization, removed and never added back.
   * TR-RPT-03's first category, verbatim: "Excluded entirely. No cash ever
   * moves." Reported separately from `expenseRemoved` because it is removed
   * for a different reason and will never come back in a later period — a
   * reader comparing the two bases is entitled to know which part of the
   * difference is timing and which part is permanent.
   */
  nonCashExpenseExcluded: Prisma.Decimal;
  /**
   * Recognition the lens removed but has NOT re-timed, because the entry
   * that eventually settles it is not one of TR-RPT-03's two named
   * settlement kinds — an accrued expense later paid, a deferred revenue
   * later collected. Stated, with its figure, rather than absorbed into
   * `expenseRemoved`: cash basis understates by exactly this much, and a
   * report that did not say so would be claiming a completeness it does not
   * have.
   */
  notYetReTimed: Prisma.Decimal;
}

/** The reads the lens needs beyond `StatementDataDeps`. Its own narrow
 * interface, for the same reason `LoanSplitProvider` is: a statement should
 * depend on the question it asks, not on a repository that can answer many. */
export interface CashBasisRepository {
  /**
   * Every RECEIPT and PAYMENT whose journal entry falls in the period, with
   * the recognition lines it settles.
   *
   * Scoped by the SETTLEMENT entry's own `entryDate`, never by the subledger
   * row's `receivedDate`/`paidDate`. The two are the same by construction,
   * and anchoring to the entry is what makes these figures comparable to a
   * ledger movement that is itself filtered on `entry_date`.
   */
  findSettlements(period: StatementPeriod): Promise<SettlementRecognition[]>;
}

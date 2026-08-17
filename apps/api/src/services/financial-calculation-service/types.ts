import type { Prisma } from '@prisma/client';
import type { AttentionItemKind, AttentionSeverity } from '@nfos/shared';
import type { MoneyAccountBalance } from '../balance-engine/types.js';

/**
 * The founder's financial position at a point in time (FR-174).
 *
 * ── Why this shape changed ──────────────────────────────────────────────
 *
 * It used to carry `totalLiquid`, the balance of a single FIXED_ASSET
 * account, and their sum — and it presented that sum as "What I Actually
 * Own". That figure excluded receivables, loans, payables and VAT payable,
 * and subtracted nothing at all, so it was **always higher than the real
 * number** and it disagreed with the Balance Sheet for the same date. Two
 * screens stating different net worths is bad; the dashboard being the
 * optimistic one is worse, because it is the screen a founder glances at
 * and the statement is the one they check.
 *
 * The doc comment that justified the approximation cited a Phase 1A
 * limitation that no longer holds: `asset-register-service` exists and
 * accrual AR posts real balances, so there is nothing left to work around.
 *
 * A position summary needs four figures — what you own, what you owe, what
 * is left, and the net — which is why they are all here.
 */
export interface PositionSummary {
  moneyLocations: MoneyAccountBalance[];
  /**
   * CF-01: the money-location subtotal. This is a COMPONENT of
   * `totalAssets`, not an addend beside it — presenting the two as things
   * to add together is exactly how the old figure double-counted cash.
   */
  totalLiquid: Prisma.Decimal;
  /** Every ASSET-typed account, with contras (accumulated depreciation)
   * already netted against what they reduce. */
  totalAssets: Prisma.Decimal;
  /** Every LIABILITY-typed account — payables, loans, VAT payable. */
  totalLiabilities: Prisma.Decimal;
  /**
   * Equity, derived from the equity and temporary accounts rather than by
   * subtraction, so that it is an INDEPENDENT answer to the question
   * `totalNetWorth` also answers. The two agreeing is then evidence. Two
   * figures agreeing by construction would have been no evidence at all.
   */
  totalEquity: Prisma.Decimal;
  /** What you own minus what you owe. Equals `totalEquity` whenever the
   * ledger balances, which every posted entry guarantees (BR-01). */
  totalNetWorth: Prisma.Decimal;
  /**
   * True when the two derivations above agree to the paisa.
   *
   * ── What this DOES prove ────────────────────────────────────────────
   *
   * That the accounting equation holds across the whole chart at `asOf`:
   * `ΣASSET − ΣLIABILITY === ΣEQUITY + ΣREVENUE − ΣEXPENSE`. The two sides
   * read DISJOINT sets of accounts — no account contributes to both — so
   * this is not the service agreeing with its own arithmetic. It is the
   * trial balance, checked at the point the figure is published.
   *
   * False can only mean the ledger was changed outside the application —
   * every posted entry balances by itself (BR-01) — so the client must SAY
   * the position does not tie out rather than quietly pick whichever figure
   * looks more plausible.
   *
   * ── What it does NOT prove ──────────────────────────────────────────
   *
   * That this screen and the Balance Sheet state the same net worth. A
   * ledger can balance perfectly while the two screens classify it
   * differently — a section boundary, a contra netting or the loan split
   * read one way here and another way there — and every figure would still
   * tie out to the paisa. Nothing computed inside one payload can catch
   * that, because a second derivation is required and this payload holds
   * only its own.
   *
   * That cross-check lives in
   * `test/services/financial-calculation-service/financial-calculation.service.test.ts`
   * ("states the same net worth the Balance Sheet states for the same
   * date"), which builds both from real posted entries and compares them.
   * It belongs in a test rather than in the response: making the request
   * path build a whole Balance Sheet in order to check itself would double
   * the work of every dashboard load, and the classification bug it guards
   * is a code change, not a runtime event.
   */
  positionTiesOut: boolean;
}

/**
 * The old name, kept as an alias so the DTO mapper, the route schema and
 * the service method can be renamed in someone else's change rather than
 * in this one.
 */
export type MoneySnapshot = PositionSummary;

export interface RunwayFigure {
  liquidBalance: Prisma.Decimal;
  avgMonthlyExpense: Prisma.Decimal;
  /** CF-02: liquid ÷ avg monthly expense (trailing N months). Null when
   * average expense is zero — "infinite runway" isn't a meaningful Decimal
   * value, so this is left for the caller to render as "not meaningful"
   * (N-07), never as a manufactured huge number. */
  runwayMonths: Prisma.Decimal | null;
}

/**
 * Derived financial figures built entirely on top of Balance Engine — never
 * recomputes a balance itself (Development Specification: "never duplicate
 * balance calculation"). It decides WHICH balances a figure needs and at
 * which date; Balance Engine decides what a balance is.
 */
export interface FinancialCalculationService {
  getMoneySnapshot(asOf?: Date): Promise<PositionSummary>;
  getRunway(trailingMonths?: number): Promise<RunwayFigure>;
}

/**
 * One thing the founder should look at (FR-176).
 *
 * Identical in shape to the DTO it becomes — there is no Decimal here and
 * nothing to round, because every figure this item carries has *already*
 * been computed by the service that owns it, and this layer only decides
 * which of them are worth saying out loud. `amount` is therefore the same
 * fixed-2dp string on both sides of the boundary, and the mapper is a
 * copy rather than a conversion. That is deliberate: an attention item is
 * a sentence and a destination, not a figure this service derived.
 */
export interface AttentionItem {
  id: string;
  kind: AttentionItemKind;
  severity: AttentionSeverity;
  /** What is true right now. */
  title: string;
  /** The imperative: what to do, and what it costs to leave it. */
  whatToDo: string;
  actionLabel: string;
  /** A real in-app route. An item with nowhere to go is a nag. */
  actionHref: string;
  count: number | null;
  amount: string | null;
}

/** One source, read. Returns zero items when that source has nothing to
 * say — never `null`, so that "nothing to report" and "did not run" can
 * never be the same value. */
export type AttentionProbe = () => Promise<AttentionItem[]>;

/**
 * Aggregates every "something is wrong or waiting" signal in the product
 * into one ordered list (FR-176). Owns no data of its own and re-derives
 * nothing — it asks six services the question each of them already
 * answers, and decides which answers are worth interrupting a founder for.
 */
export interface NeedsAttentionService {
  /** `now` is injectable so a test can state "this period ended last
   * month" without depending on the day it is run. */
  getNeedsAttention(now?: Date): Promise<AttentionItem[]>;
}

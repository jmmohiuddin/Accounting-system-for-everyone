import type { MoneyString } from '../common.js';

/**
 * "Needs attention" (FR-176) — the one place the product says, unprompted,
 * that something is wrong or waiting.
 *
 * ── Why every item carries an instruction and a destination ─────────────
 *
 * An attention panel that names a problem without a route to fix it is a
 * nag. `title` states what is true; `whatToDo` states the action, in the
 * imperative, and it is never a restatement of the title; `actionHref` is
 * the screen where that action is actually performed. All three are
 * required, which is the type system's way of making a future item that
 * only complains impossible to add.
 */

export type AttentionSeverity =
  /**
   * The books themselves may be wrong, so nothing derived from them can be
   * relied on until it is resolved. Only an integrity failure — or an
   * integrity check that could not be run — earns this.
   */
  | 'CRITICAL'
  /** Something real is waiting for the founder. The figures still hold. */
  | 'ACTION';

export type AttentionItemKind =
  | 'INTEGRITY_CHECK_FAILED'
  | 'STATEMENT_NOT_FINISHED'
  | 'ADJUSTMENT_WAITING'
  | 'PERIOD_PAST_ITS_END'
  | 'OVERDUE_FROM_CLIENTS'
  | 'OVERDUE_TO_VENDORS'
  /**
   * A probe that threw. Emitted rather than swallowed: a source that cannot
   * be read is not the same fact as a source with nothing to report, and
   * silently dropping it would let a broken check render as a clean panel —
   * the one failure mode this whole feature exists to prevent.
   */
  | 'COULD_NOT_CHECK';

export interface AttentionItemDto {
  /** Stable within a response, so React keys and tests do not depend on
   * array position. */
  id: string;
  kind: AttentionItemKind;
  severity: AttentionSeverity;
  /** What is true right now, in the founder's own language. */
  title: string;
  /** The imperative: what they do about it, and why it matters if they
   * do not. Never a paraphrase of `title`. */
  whatToDo: string;
  /** The label on the control that takes them to `actionHref`. */
  actionLabel: string;
  /** The in-app route where the fix is performed. Always a real route. */
  actionHref: string;
  /** How many things this item is about, where counting means anything;
   * `null` where it does not (an overdue total is an amount, not a tally
   * the founder acts on item by item). */
  count: number | null;
  /** The money at stake, fixed 2dp as every amount crosses this boundary
   * (Architecture §31), or `null` when the item is not about an amount.
   * `null` is never rendered as zero (N-07). */
  amount: MoneyString | null;
}

/**
 * The whole panel. `checkedAt` is stamped server-side because the panel is
 * an answer about a moment — a founder reading a stale one is being told
 * about a business that no longer exists.
 */
export interface NeedsAttentionDto {
  checkedAt: string;
  items: AttentionItemDto[];
}

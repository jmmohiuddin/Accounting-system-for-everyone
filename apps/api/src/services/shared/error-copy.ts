/**
 * Copy helpers for the sentences a failed request shows the user.
 *
 * Every dialog in `apps/web` renders a failed request as
 * `{error instanceof ApiError ? error.message : 'Something went wrong.'}`,
 * so the message an `AppError` carries IS the interface. Document 8 §13.1
 * governs it: plain, specific, calm, short sentences, no apology, no
 * exclamation marks — and §13.3 rule V-01 hard-bans the fourteen Tier 1
 * accounting terms from it, because the backend cannot know whether the
 * person reading it is in Simple mode.
 *
 * `test/lint/user-facing-error-strings.ts` enforces the vocabulary half of
 * that mechanically. This module covers the part a regular expression
 * cannot: how a figure is written.
 */

/**
 * A money figure, the way the product writes one: `৳ 2,300`, `৳ 2,300.50`.
 *
 * ── Why this never returns a minus sign ─────────────────────────────────
 *
 * "-৳ 2,300" asks the reader to work out what the minus refers to, and the
 * answer depends on which side of the sentence they are on — a shortfall,
 * an overpayment and an overdraft are all "negative" and all mean different
 * things to do next. The product's convention is to put the DIRECTION in
 * words and the MAGNITUDE in the figure: "৳ 2,300 short", "৳ 2,300 more
 * than the bill". So this formats the magnitude only, and a caller that
 * hands it a negative gets the magnitude back — the sign has to be spent on
 * a word, deliberately, in the sentence.
 *
 * Trailing `.00` is dropped, because "৳ 2,300" is how the amount was
 * spoken and typed, and two zeroes that are always zero are noise. Paisa
 * are kept whenever they are non-zero, since that is exactly when the
 * discrepancy the message is about might BE the paisa.
 */
export function formatTaka(amount: number | string): string {
  const value = Math.abs(Number(amount));
  if (!Number.isFinite(value)) return '৳ 0';
  const hasPaisa = Math.round(value * 100) % 100 !== 0;
  const formatted = value.toLocaleString('en-US', {
    minimumFractionDigits: hasPaisa ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `৳ ${formatted}`;
}

/**
 * Money-location display names, remembered so an error message can use one.
 *
 * ── Why a cache and not a lookup ────────────────────────────────────────
 *
 * Trigger 3(a) names the money location by UUID. The obvious fix — look the
 * name up when the error is caught — is not available: the trigger raised
 * inside the transaction, so that connection is ABORTED and answers every
 * further statement with 25P02 until it is rolled back. The name has to come
 * from memory.
 *
 * It is already in memory. `resolveMoneyLocation` runs before any posting
 * that can trip this rule — that is how the line got a `moneyAccountId` at
 * all — and it holds the whole row. So it records the name on the way past,
 * and `mapDatabaseError` reads it on the way back out. No call site changes,
 * and no query is attempted on a connection that cannot serve one.
 *
 * This is display text and nothing else. No balance, no rule and no decision
 * depends on it; a stale or missing entry costs the sentence a name and
 * nothing more, which is why a cache is acceptable here and would not be for
 * anything the ledger computes.
 *
 * Bounded, so a long-running process cannot grow it without limit. Eviction
 * is oldest-first, which for this purpose is also least-recently-resolved.
 */
const MAX_REMEMBERED_MONEY_LOCATIONS = 200;
const moneyLocationNames = new Map<string, string>();

export function rememberMoneyLocationName(id: string, name: string): void {
  // Delete-then-set so a re-resolved location moves to the newest position
  // and a renamed one overwrites the name we had.
  moneyLocationNames.delete(id);
  moneyLocationNames.set(id, name);
  if (moneyLocationNames.size > MAX_REMEMBERED_MONEY_LOCATIONS) {
    const oldest = moneyLocationNames.keys().next();
    if (!oldest.done) moneyLocationNames.delete(oldest.value);
  }
}

export function knownMoneyLocationNames(): ReadonlyMap<string, string> {
  return moneyLocationNames;
}

/** Test seam. No production path clears this. */
export function forgetMoneyLocationNames(): void {
  moneyLocationNames.clear();
}

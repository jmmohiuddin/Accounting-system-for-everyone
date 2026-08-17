/**
 * The running debit/credit total under a manual entry form — a DISPLAY aid,
 * and nothing else.
 *
 * ── Why this is allowed to add up at all (A6) ───────────────────────────
 *
 * Principle A6 is that the client formats and never calculates: every figure
 * on screen is one the server computed, because two implementations of the
 * same arithmetic eventually disagree and the one the user is looking at is
 * the one they will believe. This file is a deliberate, narrow exception and
 * it is worth being explicit about why it does not break the principle.
 *
 * Nothing here becomes a stored figure, a reported figure, or a decision.
 * The server decides whether an entry balances — `validateLines` in the
 * Journal Posting Service, and behind it Trigger 1 (BR-01), which is the
 * actual authority and would refuse an unbalanced entry no matter what this
 * function returned. What this produces is feedback while someone is
 * typing: an accountant filling in six lines has to be able to see the two
 * sides converge, and making them press Submit to find out is not a design,
 * it is a guessing game. Disabling Submit until the two sides agree is the
 * same aid stated as an affordance.
 *
 * If this ever disagreed with the server, the server wins and the founder
 * sees the server's own sentence — see `ManualEntryForm`, which renders the
 * backend's refusal verbatim and never substitutes a message of its own.
 *
 * ── Why it counts in paisa, as BigInt ───────────────────────────────────
 *
 * `0.1 + 0.2 !== 0.3` in IEEE 754, so a total built from `Number` would show
 * "out of balance by ৳ 0.00" on an entry that is exactly balanced —
 * a running total that tells the reader the opposite of the truth. Every
 * amount here is a fixed-2dp string (the same contract the API uses,
 * Architecture §31); it is converted to an integer number of paisa and
 * summed as BigInt, so the arithmetic is exact at any magnitude.
 */

/** A line as the form holds it: two text inputs, at most one of them used. */
export interface ManualEntryAmounts {
  debit: string;
  credit: string;
}

export interface ManualEntryTotals {
  /** Fixed-2dp strings, ready for `formatMoney` — never numbers. */
  debit: string;
  credit: string;
  /** How far apart the two sides are, always non-negative. */
  difference: string;
  /** Which side is larger, or `null` when they agree. */
  heavierSide: 'debit' | 'credit' | null;
  /**
   * True only when both sides agree AND there is something on them. An
   * entry of all zeroes "balances" arithmetically and records nothing, so
   * it must not enable Submit.
   */
  balanced: boolean;
  /** True when some field holds text that is not an amount at all. The
   * caller uses this to avoid presenting a confident total built from a
   * partial reading of what the user typed. */
  hasUnreadableAmount: boolean;
}

const PAISA_PER_TAKA = 100n;

/**
 * `"1234.5"` → `123450n` paisa. Returns `null` for anything that is not a
 * plain non-negative decimal with at most two places — including the empty
 * string's caller-handled case, which is treated as zero rather than as an
 * error by `manualEntryTotals` below.
 */
export function toPaisa(value: string): bigint | null {
  const trimmed = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const [whole = '0', fraction = ''] = trimmed.split('.');
  return BigInt(whole) * PAISA_PER_TAKA + BigInt(fraction.padEnd(2, '0'));
}

/** `123450n` → `"1234.50"` — the same fixed-2dp shape the API sends, so the
 * result can go straight into `formatMoney` with no further handling. */
export function paisaToMoneyString(paisa: bigint): string {
  const negative = paisa < 0n;
  const absolute = negative ? -paisa : paisa;
  const whole = absolute / PAISA_PER_TAKA;
  const fraction = absolute % PAISA_PER_TAKA;
  return `${negative ? '-' : ''}${whole}.${fraction.toString().padStart(2, '0')}`;
}

export function manualEntryTotals(lines: ManualEntryAmounts[]): ManualEntryTotals {
  let debit = 0n;
  let credit = 0n;
  let hasUnreadableAmount = false;

  for (const line of lines) {
    for (const [side, raw] of [
      ['debit', line.debit],
      ['credit', line.credit],
    ] as const) {
      // An untouched field is not a mistake — it is the other side of the
      // line. Only text that is present and unreadable counts as unreadable.
      if (raw.trim() === '') continue;
      const paisa = toPaisa(raw);
      if (paisa === null) {
        hasUnreadableAmount = true;
        continue;
      }
      if (side === 'debit') debit += paisa;
      else credit += paisa;
    }
  }

  const difference = debit > credit ? debit - credit : credit - debit;
  return {
    debit: paisaToMoneyString(debit),
    credit: paisaToMoneyString(credit),
    difference: paisaToMoneyString(difference),
    heavierSide: debit === credit ? null : debit > credit ? 'debit' : 'credit',
    balanced: !hasUnreadableAmount && debit === credit && debit > 0n,
    hasUnreadableAmount,
  };
}

import { Prisma } from '@prisma/client';

/**
 * DATED TAX RATES, AND THE RULES THAT KEEP A SET OF THEM HONEST.
 *
 * ── Why this is its own module ─────────────────────────────────────────
 *
 * A rate is a legal fact with a lifetime. Getting the wrong one is not a
 * rendering bug — it misstates a statutory liability on a document that
 * has already been sent to a customer, and it does so silently, because an
 * invoice taxed at the wrong rate still balances and still posts.
 *
 * So resolution and validation live here, pure and separate from any
 * jurisdiction, for the same reason `accrual-posting.ts` is separate from
 * the service that calls it: it can be tested exhaustively against
 * hand-computed windows with no database in the way, and — the part that
 * matters for R-09 — every check can be handed a deliberately broken set
 * and shown to fail.
 *
 * ── The shape mirrors the `TaxRate` table it will be loaded from ───────
 *
 * TRD §4.13 specifies `TaxRate(taxCodeId, rate, effectiveFrom, effectiveTo?)`
 * with a unique on `(taxCodeId, effectiveFrom)`. These functions take that
 * shape as plain data, so when the table exists the rows are read and
 * passed straight in — no contract changes, and the validation below
 * becomes the check that runs when a rate is added rather than a check on
 * a literal.
 *
 * ── Boundary semantics, stated once because everything depends on them ─
 *
 * `effectiveFrom` and `effectiveTo` are both INCLUSIVE, and both are
 * compared at UTC-midnight granularity. A rate change takes effect on a
 * calendar DAY: an invoice dated exactly on `effectiveFrom` gets the NEW
 * rate, and one dated exactly on `effectiveTo` gets the OLD one. Adjacent
 * windows therefore meet as `effectiveTo = the day before the next
 * effectiveFrom`, with no shared day.
 *
 * Comparing at UTC midnight rather than by instant is deliberate: an
 * invoice issued at 09:00 local time in Dhaka is the same taxable day as
 * one issued at 23:00, and an instant comparison would put them in
 * different rate windows for a change dated between them.
 */

export interface RateWindow {
  /** Inclusive, UTC. */
  effectiveFrom: Date;
  /** Inclusive, UTC. `null` means OPEN — the current rate, with no known
   * end. Exactly one window may be open, and it must be the latest. */
  effectiveTo: Date | null;
  /** A decimal fraction: 0.05 is 5%. */
  rate: Prisma.Decimal;
}

/** Midnight UTC on the same calendar day — see the header for why every
 * comparison in this module goes through it. */
export function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function day(date: Date): number {
  return startOfUtcDay(date).getTime();
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Every rule a set of rate windows must satisfy. Throws on the first
 * violation with a message naming the offending dates, because these are
 * developer/configuration errors surfaced at startup or at the point a rate
 * is added — not user input to be collected and re-presented.
 *
 * ── What is checked, and what is deliberately NOT ──────────────────────
 *
 * Checked: a non-empty set; no window ending before it starts; no two
 * windows overlapping; at most one open window and it must be the latest;
 * no negative rate.
 *
 * NOT checked: GAPS. A set may legitimately have a hole — "this module has
 * no record of the rate between these dates" is a true and useful thing to
 * be able to say. A gap is safe because `rateOn` REFUSES inside it rather
 * than guessing; forbidding gaps would force someone to invent a rate for
 * an era they do not know, which is the failure this whole module exists to
 * prevent. Overlaps are different: they make the answer ambiguous, and an
 * ambiguous rate resolves to whichever row happens to sort first.
 */
export function validateRateWindows(windows: readonly RateWindow[], label: string): void {
  if (windows.length === 0) {
    throw new Error(`${label}: no rate windows are defined. A tax with no rate cannot be applied.`);
  }

  for (const w of windows) {
    if (w.rate.isNegative()) {
      throw new Error(
        `${label}: the window starting ${iso(w.effectiveFrom)} has a negative rate (${w.rate.toString()}).`,
      );
    }
    if (w.effectiveTo !== null && day(w.effectiveTo) < day(w.effectiveFrom)) {
      throw new Error(
        `${label}: the window ${iso(w.effectiveFrom)}..${iso(w.effectiveTo)} ends before it starts.`,
      );
    }
  }

  const open = windows.filter((w) => w.effectiveTo === null);
  if (open.length > 1) {
    throw new Error(
      `${label}: ${open.length} windows are open-ended (${open
        .map((w) => iso(w.effectiveFrom))
        .join(', ')}). Only the current rate may have no end date.`,
    );
  }
  if (open.length === 1) {
    const latestStart = Math.max(...windows.map((w) => day(w.effectiveFrom)));
    if (day(open[0]!.effectiveFrom) < latestStart) {
      throw new Error(
        `${label}: the open-ended window starts ${iso(open[0]!.effectiveFrom)} but a later window ` +
          'starts after it. An open window must be the most recent one, or it silently swallows ' +
          'every rate that follows.',
      );
    }
  }

  // Pairwise, because the set is tiny and a sort-then-scan would have to
  // decide how to order two windows that start on the same day — which is
  // itself one of the overlaps being looked for.
  for (let i = 0; i < windows.length; i++) {
    for (let j = i + 1; j < windows.length; j++) {
      const a = windows[i]!;
      const b = windows[j]!;
      const aEnd = a.effectiveTo === null ? Infinity : day(a.effectiveTo);
      const bEnd = b.effectiveTo === null ? Infinity : day(b.effectiveTo);
      if (day(a.effectiveFrom) <= bEnd && day(b.effectiveFrom) <= aEnd) {
        throw new Error(
          `${label}: the windows starting ${iso(a.effectiveFrom)} and ${iso(b.effectiveFrom)} ` +
            'overlap. An invoice inside the overlap would be taxed at whichever rate happened to ' +
            'be found first.',
        );
      }
    }
  }
}

/**
 * The rate in force on a date, or a loud refusal.
 *
 * Refusing is the whole point of the return type being `Prisma.Decimal`
 * rather than `Decimal | null`. A caller handed `null` has to decide what
 * to do with it, and the tempting decision — treat it as zero — posts an
 * invoice with no tax and nothing on the record saying why. A date outside
 * every known window is a question this module cannot answer, and saying so
 * is the only safe answer.
 */
export function rateOn(windows: readonly RateWindow[], date: Date, label: string): Prisma.Decimal {
  const target = day(date);
  const found = windows.find(
    (w) =>
      day(w.effectiveFrom) <= target && (w.effectiveTo === null || target <= day(w.effectiveTo)),
  );

  if (!found) {
    throw new Error(
      `${label}: no rate is on record for ${iso(date)}. An invoice cannot be taxed at a rate ` +
        'that does not exist.',
    );
  }
  return found.rate;
}

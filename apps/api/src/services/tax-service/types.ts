import type { Prisma } from '@prisma/client';

/**
 * ═══════════════════════════════════════════════════════════════════════
 * FR-211 — THE CONTRACT A TAX MODULE PLUGS IN WITH
 * ═══════════════════════════════════════════════════════════════════════
 *
 * FR-210: *"The accounting core is jurisdiction-neutral. No tax rate,
 * category or rule lives in it."*
 * FR-213: *"Tax-related figures on financial statements are produced by the
 * core (a tax payable account balance); tax COMPUTATION is always the
 * module's."*
 *
 * ── What this replaces, and why the direction matters ──────────────────
 *
 * Until now `client-due-service/client-due.service.ts` imported
 * `salesTaxRate()` from `config/tax-policy.ts` and computed VAT itself. The
 * rate had already been lifted out of the arithmetic into one seam — a real
 * improvement — but the core still REACHED OUT for a rate rather than being
 * HANDED an amount, so FR-210 was only half closed. `tax-policy.ts` said so
 * in its own header and named the remaining step; this module is that step,
 * and that file is deleted by the change that introduces this one.
 *
 * The direction is the whole point. A core that asks "what is the rate?"
 * has a jurisdiction inside it, however thin the seam. A core that is told
 * "the tax is 50.00" has none, and the module answering can be Bangladesh
 * VAT today and something else tomorrow with no accounting code changed.
 *
 * ── Why the request carries a DATE ─────────────────────────────────────
 *
 * A rate is a legal fact with a lifetime, not a constant. The day
 * Bangladesh moves off 5%, invoices issued before that date must still
 * compute at 5% — otherwise reissuing or recomputing an old invoice
 * silently restates a liability that was correctly recorded. So the module
 * is asked for the rate in force ON A DATE, never for "the rate", and the
 * date is a required field rather than an optional one that defaults to
 * now. Defaulting to now is precisely the bug: it is invisible, and it is
 * only wrong for historical documents.
 *
 * This is the same reasoning that puts an asset's three accounts ON the
 * asset row at acquisition rather than re-resolving them at each posting.
 */

/** What a jurisdiction did to an amount, in terms the core never
 * interprets — it stores and displays them, nothing more. */
export type TaxTreatment = 'STANDARD' | 'EXEMPT' | 'ZERO_RATED';

export interface SalesTaxRequest {
  /** The net amount tax is computed on — for an invoice, its subtotal. */
  taxableAmount: Prisma.Decimal;
  /**
   * The founder's declaration that this supply is exempt, with the reason
   * BR-15 requires alongside it.
   *
   * Passed to the MODULE rather than acted on by the core, because whether
   * an exemption is available at all, and what it does to the amount, is a
   * jurisdiction rule. The core's only interest in `exemptReason` is that
   * it is recorded (BR-15); it never reads it.
   */
  exempt: boolean;
  exemptReason?: string;
  /** The date of supply. The module applies the rate in force THEN — see
   * the header for why this is required rather than defaulted. */
  onDate: Date;
}

export interface SalesTaxComputation {
  /** The figure the core stores on the invoice and credits to TAX_PAYABLE.
   * Never negative; zero is a legitimate answer. */
  amount: Prisma.Decimal;
  /** The rate that produced it, as a decimal fraction (0.05 = 5%). Carried
   * so a reader can be shown WHY the amount is what it is, and so an
   * historical invoice can state the rate that applied to it rather than
   * today's. */
  rate: Prisma.Decimal;
  treatment: TaxTreatment;
  /** One sentence a founder can read, built next to the arithmetic it
   * explains — the same discipline TR-DEP-02's term explanation follows,
   * and for the same reason: an explanation assembled elsewhere eventually
   * disagrees with the figure it describes. */
  explanation: string;
}

/**
 * FR-211's "defined contract". A jurisdiction implements this and nothing
 * else; the accounting core depends on this interface and never on an
 * implementation.
 *
 * Deliberately NOT a class to extend. A module is data plus a pure
 * function — it reads no database, holds no state, and is fully testable
 * against hand-computed figures without a fixture.
 */
export interface TaxModule {
  /** For display and for the return summary's heading. Never branched on
   * by the core: a `if (jurisdiction === 'BD')` anywhere in the accounting
   * code would reintroduce exactly what FR-210 removes. */
  readonly jurisdiction: string;
  computeSalesTax(request: SalesTaxRequest): SalesTaxComputation;
}

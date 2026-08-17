import { Prisma } from '@prisma/client';

/**
 * THE ONE PLACE a jurisdiction's sales-tax rate is stated.
 *
 * ── FR-210 IS PARTIALLY CLOSED BY THIS FILE, NOT FULLY. READ THIS. ──────
 *
 * FR-210: *"The accounting core is jurisdiction-neutral. No tax rate,
 * category or rule lives in it."*
 *
 * What was wrong: `services/client-due-service/due-calculation.ts` declared
 * `export const VAT_RATE = new Prisma.Decimal('0.05')` and applied it, so
 * every invoice the system has ever posted had Bangladesh's 5% rate baked
 * into the calculation module. That also blocks per-line tax (FR-71), which
 * is why `InvoiceLine` has no tax fields: with one rate for the whole
 * system there was nothing per-line to store.
 *
 * What this change ACHIEVED: no tax rate lives in the calculation module
 * any more, and the rate now enters through a single deployment-config
 * seam. `computeVatAmount` takes the rate as a required argument and has no
 * opinion about its value.
 *
 * What it did NOT achieve, and nobody should claim it did: the rate moved
 * ONE LAYER UP, and that layer is still inside the accounting core.
 * `client-due-service/client-due.service.ts` imports `salesTaxRate()` from
 * here, so the core still REACHES OUT for a rate rather than being HANDED
 * one. Strictly better than a literal buried in the arithmetic — one seam
 * instead of a constant, and a rate the calculation cannot silently choose
 * — but it is not yet jurisdiction-neutrality.
 *
 * THE REMAINING STEP, stated here so whoever builds M22 need not
 * rediscover it: per FR-211 and FR-213, the tax MODULE computes the tax
 * amount and passes it INTO the core as an input; the core keeps only a tax
 * payable account balance and never computes a tax figure at all
 * (Document 1 §27: "It never computes a tax amount"). Concretely:
 * `createInvoice` receives a tax AMOUNT alongside its lines instead of
 * calling `salesTaxRate()` — at which point this file is deleted and
 * `computeVatAmount` loses its last caller. The posting rules underneath
 * (`accrual-posting.ts`) already take the amount as input and need no
 * change at all; that half of FR-210 was already right and stays right.
 *
 * ── Why configuration and not the `Policy` table ────────────────────────
 *
 * `Policy` is a key/value table that would have worked mechanically, and
 * was considered. Three reasons against it:
 *
 *   1. It is an async database read, so `ClientDueService` would need a
 *      `PolicyRepository` injected purely to learn a constant.
 *   2. There is no seed row for a tax rate, and a rate is not one of the
 *      settings `policy-service/policy-registry.ts` declares. Putting the
 *      rate there would advertise founder-configurability that does not
 *      exist.
 *
 *      **This paragraph used to cite a live example, and the example has
 *      since been fixed.** `seed.ts` stored
 *      `reconciliation_date_tolerance_days: 3` as a Policy while
 *      `matching-engine.ts` hard-coded the same number and nothing read the
 *      row — editing the policy changed nothing and the system merely
 *      LOOKED configured. `ReconciliationService` now reads it through
 *      `PolicyService`, and the register's own test refuses to offer any
 *      setting that nothing consumes. The reasoning above still holds for a
 *      tax rate; it is no longer an argument about a table with no writer,
 *      because the writer now exists.
 *   3. Real, per-jurisdiction, per-category, effective-dated rate
 *      configuration is what the tax module (M22, Phase 3) is FOR. This
 *      file is explicitly the placeholder until then, not a design that
 *      competes with it.
 *
 * ── Why there is no environment variable ────────────────────────────────
 *
 * A tax rate is not a per-deployment knob; it is a legal fact about where
 * the business trades, and getting it wrong misstates a liability. An env
 * var would make it silently mistypable at deploy time with nothing to
 * validate it against. A committed, reviewed constant is the honest shape
 * until M22 provides rates with the effective dates and category rules that
 * make them safe to vary.
 *
 * ── WHEN M22 LANDS ──────────────────────────────────────────────────────
 *
 * Delete this file, and delete `salesTaxRate()`'s single call site in
 * `createInvoice` with it. Because the rate is already a value passed
 * inward rather than a constant reached for mid-calculation, that call site
 * is ONE assignment — `const vatAmount = <the module's amount>` — and
 * nothing downstream of it moves: `buildInvoiceIssueLines` takes the amount
 * already, `Invoice.vatAmount` stores it already, and no posting rule
 * changes. The seam is deliberately that small; it is what this file buys.
 */

/**
 * Bangladesh VAT, flat 5% (BR-15/RV-08, founder decision 2026-07-23).
 *
 * Unchanged in value from the `VAT_RATE` it replaces — this was a refactor
 * of where the number comes from, never of the number.
 * `test/services/client-due-service/tax-rate-boundary.test.ts` pins that
 * byte-for-byte by reimplementing the old rule and comparing posted lines.
 */
const BANGLADESH_VAT_RATE = new Prisma.Decimal('0.05');

/**
 * The sales-tax rate to apply to an invoice, as a decimal fraction
 * (0.05 = 5%).
 *
 * A function rather than an exported constant, deliberately: callers cannot
 * come to depend on it being a compile-time literal, so M22 can replace the
 * body with a real per-jurisdiction lookup without touching a single call
 * site.
 */
export function salesTaxRate(): Prisma.Decimal {
  return BANGLADESH_VAT_RATE;
}

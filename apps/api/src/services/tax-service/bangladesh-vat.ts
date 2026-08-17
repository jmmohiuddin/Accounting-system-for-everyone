import { Prisma } from '@prisma/client';
import { rateOn, validateRateWindows, type RateWindow } from './rate-windows.js';
import type { SalesTaxComputation, SalesTaxRequest, TaxModule } from './types.js';

/**
 * FR-212 — Bangladesh VAT, the FIRST tax module. "It is a module, not a
 * core assumption."
 *
 * ── Same number, different home ────────────────────────────────────────
 *
 * The rate is 5% (BR-15/RV-08, founder decision 2026-07-23) and is
 * unchanged in value from the `salesTaxRate()` this replaces. What moved is
 * where it lives: out of `config/tax-policy.ts` — which was inside the
 * accounting core, and said so — and into the jurisdiction module that is
 * entitled to know it. `tax-rate-boundary.test.ts` pins that the posted
 * amounts did not move.
 *
 * ── Why the rates are a DATED TABLE and not a constant ─────────────────
 *
 * This is the single most important decision in the file, and it is here
 * BEFORE there is a second rate on purpose.
 *
 * A rate written as one constant is correct exactly until the day it
 * changes, and on that day it becomes retroactively wrong for every
 * document already issued: recomputing a 2026 invoice would apply a 2028
 * rate and silently restate a liability that was recorded correctly. That
 * failure is invisible — the arithmetic still balances, the invoice still
 * posts, and only the figure is wrong.
 *
 * So rates are dated WINDOWS — `(effectiveFrom, effectiveTo, rate)`, both
 * bounds inclusive — and `rateOn` returns the rate of the window CONTAINING
 * the date, refusing when none does. Adding a rate change is appending one
 * row and closing the previous one, which cannot alter any figure computed
 * for an earlier date. `rate-windows.ts` holds that logic and the rules
 * that stop a set of windows being malformed.
 *
 * ── The relationship to the `TaxRate` TABLE ────────────────────────────
 *
 * TRD §4.13 specifies a `TaxRate` model with exactly this shape
 * (`taxCodeId`, `rate`, `effectiveFrom`, `effectiveTo?`, unique on
 * `(taxCodeId, effectiveFrom)`). That table does not exist yet — Prisma is
 * held by another change — so the rows live here as a literal.
 *
 * That is a deliberate ordering, not a shortcut. Because the SHAPE is
 * already dated, moving these rows into the table later swaps the SOURCE of
 * `rateOn` and touches neither this module's contract nor a single caller.
 * Had the rate shipped as a constant first, that same move would have been
 * a behavioural change to every call site instead of a data migration.
 */

const LABEL = 'Bangladesh VAT';

/**
 * The rate windows. ONE today, open-ended.
 *
 * The 1970 start is not a claim that Bangladesh has charged 5% since 1970.
 * It is the statement that this module has no record of any earlier rate
 * and will not be asked to answer for one — with `effectiveTo: null`
 * marking it as the CURRENT rate, the one a change would close off rather
 * than overwrite.
 *
 * Adding a change is appending one row and closing this one:
 *
 *   { effectiveFrom: 1970-01-01, effectiveTo: 2028-06-30, rate: 0.05 }
 *   { effectiveFrom: 2028-07-01, effectiveTo: null,       rate: 0.075 }
 *
 * which cannot alter any figure computed for a date before 2028-07-01.
 * That property is the entire reason for the shape, and
 * `validateRateWindows` is what stops the append being done wrong — by
 * leaving both windows open, or by overlapping them on the boundary day.
 */
const RATES: readonly RateWindow[] = [
  {
    effectiveFrom: new Date(Date.UTC(1970, 0, 1)),
    effectiveTo: null,
    rate: new Prisma.Decimal('0.05'),
  },
];

// Checked once, at module load, rather than on every invoice. A malformed
// rate table is a deployment error and should stop the process rather than
// surface as a wrong figure on the first invoice of the day.
validateRateWindows(RATES, LABEL);

const ZERO = new Prisma.Decimal(0);

/**
 * ── ROUNDING IS HALF-UP HERE, DELIBERATELY. DO NOT "FIX" IT TO FLOOR. ───
 *
 * `toDecimalPlaces(2)` takes Decimal's default, ROUND_HALF_UP. This is
 * byte-for-byte the arithmetic `computeTaxAmount` performed before M22, so
 * moving tax into this module shifted no posted figure — which
 * `tax-rate-boundary.test.ts` exists to prove.
 *
 * It LOOKS inconsistent with the rest of the codebase. The inconsistency is
 * correct, so the reasoning is recorded here rather than left for the next
 * reader to guess at — or to "correct".
 *
 * `adjustment-service/rounding.ts`, the loan schedule and the depreciation
 * schedule all round DOWN (ROUND_FLOOR) and place the residual somewhere
 * named — the final period, deliberately. That convention exists for
 * SPLITTING ONE TOTAL ACROSS N PARTS, where the parts must sum back to the
 * whole exactly: floor each share and the leftover paisa has to land
 * somewhere chosen rather than evaporate, or the schedule never closes its
 * prepaid asset to zero.
 *
 * **Tax is not a split.** It is one multiplication of an amount by a rate.
 * No total is being divided, there are no N parts to reconcile, and so
 * there is no residual to place — the convention has nothing to attach to.
 *
 * Applying it anyway would not be a harmless consistency win. Flooring
 * takes 333.33 x 5% from 16.67 to 16.66, which:
 *   - under-collects a STATUTORY LIABILITY by up to a paisa on every
 *     invoice, systematically and in one direction;
 *   - restates every VAT figure this system has ever posted; and
 *   - breaks `tax-rate-boundary.test.ts`, whose whole job is proving no
 *     posted amount moved across either refactor.
 *
 * If a jurisdiction ever mandates a different rounding rule for its tax,
 * that is a fact about THAT jurisdiction and belongs in ITS module — which
 * is a second reason this sits here rather than in a shared helper.
 */
function taxOn(taxableAmount: Prisma.Decimal, rate: Prisma.Decimal): Prisma.Decimal {
  return taxableAmount.times(rate).toDecimalPlaces(2);
}

function formatRate(rate: Prisma.Decimal): string {
  // `0.05` -> `5%`, `0.075` -> `7.5%`. Trailing zeros dropped so the common
  // case does not read as "5.00%", which looks like a precision the rate
  // does not claim.
  return `${rate.times(100).toDecimalPlaces(4).toString()}%`;
}

export const bangladeshVat: TaxModule = {
  jurisdiction: 'Bangladesh VAT',

  computeSalesTax(request: SalesTaxRequest): SalesTaxComputation {
    const rate = rateOn(RATES, request.onDate, LABEL);

    // BR-15: an exemption is the founder's declaration and it zeroes the
    // amount. The rate is still REPORTED — "exempt from 5%" is a more
    // useful sentence than "exempt", and it is what makes an exemption
    // reviewable rather than merely recorded.
    if (request.exempt) {
      return {
        amount: ZERO,
        rate,
        treatment: 'EXEMPT',
        explanation: `Exempt from the ${formatRate(rate)} VAT that would otherwise apply${
          request.exemptReason ? `: ${request.exemptReason}` : ''
        }.`,
      };
    }

    // A negative taxable amount is not a jurisdiction question — it is a
    // malformed invoice, and a module that quietly returned a negative tax
    // would credit TAX_PAYABLE the wrong way and balance while doing it.
    if (request.taxableAmount.isNegative()) {
      throw new Error(
        `Cannot compute VAT on a negative amount (${request.taxableAmount.toFixed(2)}).`,
      );
    }

    const amount = taxOn(request.taxableAmount, rate);
    return {
      amount,
      rate,
      treatment: 'STANDARD',
      explanation: `${formatRate(rate)} VAT on ${request.taxableAmount.toFixed(2)}.`,
    };
  },
};

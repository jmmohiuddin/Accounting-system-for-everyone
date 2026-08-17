import { Prisma } from '@prisma/client';
import type { DepreciationMethod, GoverningLife } from '@prisma/client';
import { ValidationError } from '../../errors/AppError.js';

const { Decimal } = Prisma;

/**
 * The terms a schedule is generated from — a structural subset of the
 * `Asset` row, so an Asset can be passed straight in, and so this module
 * can be tested without a database, an account, or a journal entry
 * existing. Every function in this file is a pure function of its
 * arguments; nothing here reads or writes anything.
 */
export interface DepreciableTerms {
  cost: Prisma.Decimal | string | number;
  salvageValue: Prisma.Decimal | string | number;
  usefulLifeMonths: number;
  /** Intangibles only (FR-120). See `resolveTerm`. */
  legalLifeMonths?: number | null;
  /** The date the asset was READY FOR USE — not the date it was bought. */
  inServiceDate: Date;
  method: DepreciationMethod;
  /** UNITS_OF_PRODUCTION only. */
  totalExpectedUnits?: Prisma.Decimal | string | number | null;
}

/**
 * One planned period — exactly the shape of a `DepreciationSchedule` row,
 * minus the ids and the posting state the repository owns.
 */
export interface ScheduledDepreciation {
  periodNumber: number;
  periodStart: Date;
  periodEnd: Date;
  openingBookValue: Prisma.Decimal;
  depreciationAmount: Prisma.Decimal;
  accumulatedDepreciation: Prisma.Decimal;
  closingBookValue: Prisma.Decimal;
  unitsThisPeriod: Prisma.Decimal | null;
  governingLife: GoverningLife;
}

/** TR-DEP-02's answer, as a pair rather than a bare number, because FR-121
 * requires the system to state WHICH life governed and not only how long
 * the term is. */
export interface ResolvedTerm {
  months: number;
  governingLife: GoverningLife;
}

/**
 * TR-DEP-02 / FR-121 — amortize over `min(usefulLifeMonths,
 * legalLifeMonths)`, and record and DISPLAY which one governed.
 *
 * The second half of that sentence is the reason this returns a pair. A
 * function returning just the number would satisfy the arithmetic and fail
 * the requirement: FR-121 asks the system to explain a figure ("the system
 * stating which life governs and why"), and an explanation cannot be
 * reconstructed from the minimum after the fact — 60 months tells you
 * nothing about whether the patent expires then or the business simply
 * stops expecting to benefit.
 *
 * `EQUAL` is a third value rather than an arbitrary tiebreak toward one
 * side. When the two lives are the same number of months, the honest
 * answer to "which one governed" is "both, and it makes no difference",
 * and displaying either one alone would state a fact the system does not
 * have.
 *
 * A missing legal life (every tangible asset, and an intangible whose
 * protection does not expire) is `USEFUL` — not because legal lost the
 * comparison, but because there was no comparison to make.
 */
export function resolveTerm(
  usefulLifeMonths: number,
  legalLifeMonths?: number | null,
): ResolvedTerm {
  if (legalLifeMonths === undefined || legalLifeMonths === null) {
    return { months: usefulLifeMonths, governingLife: 'USEFUL' };
  }
  if (legalLifeMonths < usefulLifeMonths) {
    return { months: legalLifeMonths, governingLife: 'LEGAL' };
  }
  if (legalLifeMonths > usefulLifeMonths) {
    return { months: usefulLifeMonths, governingLife: 'USEFUL' };
  }
  return { months: usefulLifeMonths, governingLife: 'EQUAL' };
}

/**
 * Adds whole months to a UTC date, clamping to the last day of the target
 * month. Identical in behaviour and in reasoning to
 * `loan-service/schedule.ts`'s function of the same name, and deliberately
 * NOT imported from there: the two registers are separate modules by
 * standing founder decision, and a shared date helper is the seam through
 * which a change made for a loan would silently re-date every asset
 * schedule in the system.
 */
export function addMonthsUtc(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const lastDayOfTargetMonth = new Date(Date.UTC(year, month + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month + months, Math.min(day, lastDayOfTargetMonth)));
}

/** Midnight UTC on the same calendar day. Every date column in this schema
 * is `@db.Date`, which Prisma returns as midnight UTC. */
export function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/** First calendar day of the month `offset` months after `date`'s month. */
export function startOfMonthUtc(date: Date, offset = 0): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1));
}

/** Last calendar day of the month `offset` months after `date`'s month.
 * Day 0 of the following month is the target month's last day. */
export function endOfMonthUtc(date: Date, offset = 0): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset + 1, 0));
}

/**
 * ═══════════════════════════════════════════════════════════════════════
 * THE DEPRECIATION SCHEDULE (TRD §5.5, FR-112, FR-113)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * ── There is no convention here, and that is deliberate ────────────────
 *
 * Textbook depreciation is littered with conventions for the first and
 * last partial period: half-year, mid-month, mid-quarter. NONE of them
 * appears anywhere in this system's specification, and none is invented
 * here. Adding one would be a tax-jurisdiction choice smuggled in as an
 * implementation detail, and it would be invisible in the output — every
 * figure would look plausible and every figure would be wrong by half a
 * period.
 *
 * Partial periods are handled by ONE rule and nothing else:
 *
 *     `inServiceDate` decides which calendar month is period 1.
 *
 * The schedule's unit is the month, so an asset placed in service on the
 * 20th of March takes a full month's depreciation for March, and its last
 * period is `usefulLifeMonths − 1` months later. Period 1's `periodStart`
 * is the in-service date itself rather than the 1st, because the asset was
 * not in service on the 1st and a row claiming otherwise would be a small
 * false statement printed on a schedule an accountant reads.
 *
 * ── The three methods ──────────────────────────────────────────────────
 *
 *   STRAIGHT_LINE        (cost − salvage) / n
 *   DOUBLE_DECLINING     openingBookValue × (2 / n)
 *   UNITS_OF_PRODUCTION  ((cost − salvage) / totalExpectedUnits) × units
 *
 * ── The one rule that makes all three land exactly on salvage ──────────
 *
 * Every method is generated by the same loop, and the loop has exactly two
 * cases:
 *
 *   ordinary period k < n:  amount = clamp(floor2(methodAmount), 0, opening − salvage)
 *   FINAL period k = n:     amount = opening − salvage
 *
 * That single pair of lines discharges three separate requirements at once,
 * which is why it is written once rather than three times:
 *
 * 1. **TR-DEP-01 / INV-13 — accumulated depreciation may never exceed
 *    `cost − salvage`.** Not "is checked afterwards and found not to":
 *    every ordinary period is capped at exactly the room remaining, so
 *    exceeding the ceiling is not a state this generator can produce. A
 *    ceiling enforced by construction cannot be defeated by a rounding
 *    edge case nobody thought to test.
 *
 * 2. **The double-declining true-up (FR-113, §5.5).** Pure DDB is
 *    asymptotic — `opening × 2/n` never reaches zero, so book value
 *    approaches salvage and never arrives. The final period taking
 *    `opening − salvage` IS the true-up the specification names, and it
 *    lands on salvage EXACTLY, by subtraction rather than by two
 *    independent calculations agreeing.
 *
 * 3. **Rounding residue, in all three methods.** `floor2` leaves each
 *    ordinary period at or below its exact share, so a residue of up to
 *    `0.01 × (n−1)` accumulates. The final period absorbs the whole of it
 *    in one named place, so every ordinary row is a figure a reader can
 *    reproduce on a calculator, and the schedule still sums to exactly
 *    `cost − salvage`.
 *
 * Why FLOOR and not round-half-up: half-up can allocate MORE than the
 * exact share to each ordinary period, and over a long life that overshoot
 * compounds — 0.10 of depreciable cost over 20 periods rounds to 0.01 each,
 * 0.19 in the first nineteen periods against 0.10 available, and the final
 * period would have to be NEGATIVE to correct it. Flooring makes the final
 * period the largest and never negative. This is the same proof, and the
 * same choice for the same reason, as `loan-service/schedule.ts`.
 *
 * ── What NONE produces ─────────────────────────────────────────────────
 *
 * An empty array. NONE is not "unconfigured" — it is the statement that
 * this asset does not depreciate (land; or an asset acquired before this
 * module existed, which the migration backfilled to NONE precisely so that
 * the first run of the posting job would not silently restate its whole
 * history). An asset with no schedule posts nothing, forever, which is
 * exactly right.
 */
export function generateSchedule(terms: DepreciableTerms): ScheduledDepreciation[] {
  const cost = new Decimal(terms.cost);
  const salvage = new Decimal(terms.salvageValue);

  if (!cost.greaterThan(0)) {
    throw new ValidationError('An asset cost must be greater than zero');
  }
  if (salvage.isNegative()) {
    throw new ValidationError('A salvage value cannot be negative');
  }
  if (salvage.greaterThan(cost)) {
    throw new ValidationError('A salvage value cannot be greater than the asset cost');
  }
  if (!Number.isInteger(terms.usefulLifeMonths) || terms.usefulLifeMonths < 1) {
    throw new ValidationError('A useful life must be a whole number of months, at least 1');
  }
  if (
    terms.legalLifeMonths !== undefined &&
    terms.legalLifeMonths !== null &&
    (!Number.isInteger(terms.legalLifeMonths) || terms.legalLifeMonths < 1)
  ) {
    throw new ValidationError('A legal life must be a whole number of months, at least 1');
  }

  if (terms.method === 'NONE') {
    return [];
  }

  const { months: periods, governingLife } = resolveTerm(
    terms.usefulLifeMonths,
    terms.legalLifeMonths,
  );

  const depreciableCost = cost.minus(salvage);
  const inService = startOfUtcDay(terms.inServiceDate);

  const amountFor = buildMethod(terms, periods, depreciableCost);

  const rows: ScheduledDepreciation[] = [];
  let bookValue = cost;
  let accumulated = new Decimal(0);

  for (let periodNumber = 1; periodNumber <= periods; periodNumber += 1) {
    const openingBookValue = bookValue;
    // The room left before the TR-DEP-01 ceiling. Never negative: the
    // previous iteration's clamp guarantees book value never falls below
    // salvage, so this is the invariant that keeps itself true.
    const room = openingBookValue.minus(salvage);

    const planned = amountFor(periodNumber, openingBookValue);
    const depreciationAmount =
      periodNumber === periods ? room : clamp(planned.amount, new Decimal(0), room);

    bookValue = openingBookValue.minus(depreciationAmount);
    accumulated = accumulated.plus(depreciationAmount);

    rows.push({
      periodNumber,
      // Period 1 starts the day the asset entered service; every later
      // period is a whole calendar month.
      periodStart: periodNumber === 1 ? inService : startOfMonthUtc(inService, periodNumber - 1),
      periodEnd: endOfMonthUtc(inService, periodNumber - 1),
      openingBookValue,
      depreciationAmount,
      accumulatedDepreciation: accumulated,
      closingBookValue: bookValue,
      unitsThisPeriod: planned.units,
      governingLife,
    });
  }

  return rows;
}

/** What one period's method produces, before the ceiling clamp and before
 * the final period's true-up overrides it. `units` rides along because a
 * units-of-production row must record the figure its amount was derived
 * from or it states a number it cannot justify. */
interface PlannedAmount {
  amount: Prisma.Decimal;
  units: Prisma.Decimal | null;
}

/**
 * Returns the per-period amount function for one method. Built ONCE per
 * schedule rather than branched inside the loop, so the per-method
 * constants (the declining rate, the per-unit rate) are computed once and
 * the loop above stays a single readable statement of the shared rule.
 */
function buildMethod(
  terms: DepreciableTerms,
  periods: number,
  depreciableCost: Prisma.Decimal,
): (periodNumber: number, openingBookValue: Prisma.Decimal) => PlannedAmount {
  switch (terms.method) {
    case 'STRAIGHT_LINE': {
      // The same figure every period. Computed once, outside the loop, so
      // the schedule cannot drift period to period.
      const perPeriod = floor2(depreciableCost.dividedBy(periods));
      return () => ({ amount: perPeriod, units: null });
    }

    case 'DOUBLE_DECLINING': {
      // Twice the straight-line RATE (2/n), applied to the DECLINING book
      // value — which is why this is `openingBookValue × rate` and not
      // `depreciableCost × rate`. Salvage does not enter the ordinary
      // periods at all under this method; it enters only as the ceiling
      // that clamps them and as the final period's true-up target. That is
      // the standard and the specification's formula, and it is the part
      // people most often get wrong by subtracting salvage first.
      const rate = new Decimal(2).dividedBy(periods);
      return (_periodNumber, openingBookValue) => ({
        amount: floor2(openingBookValue.times(rate)),
        units: null,
      });
    }

    case 'UNITS_OF_PRODUCTION': {
      const totalUnits = new Decimal(terms.totalExpectedUnits ?? 0);
      if (!totalUnits.greaterThan(0)) {
        throw new ValidationError(
          'Units of production needs a total expected units figure greater than zero',
        );
      }
      // NOT rounded to 2dp: this is a rate per unit, not money, and
      // rounding it before multiplying would move the error by the unit
      // count. Decimal.js carries it at full precision and only the
      // PRODUCT is rounded, which is where money actually appears.
      const perUnit = depreciableCost.dividedBy(totalUnits);

      // The PLAN assumes the asset produces its expected units evenly over
      // its life, because at generation time nothing has been produced yet
      // and an even split is the only defensible forecast. Actual output
      // is recorded later and the schedule recalculated against it
      // (`recalculate`), which is why `unitsThisPeriod` is stored per row
      // rather than recomputed at render.
      const plannedUnits = totalUnits.dividedBy(periods);
      const ordinaryUnits = floor4(plannedUnits);
      return (periodNumber) => {
        // The last period takes the unit residue for exactly the reason it
        // takes the money residue — so the units column sums to the total
        // expected units rather than to slightly less.
        const units =
          periodNumber === periods
            ? totalUnits.minus(ordinaryUnits.times(periods - 1))
            : ordinaryUnits;
        return { amount: floor2(perUnit.times(units)), units };
      };
    }

    case 'NONE':
      // Unreachable: `generateSchedule` returns before building a method
      // for NONE. Present so the switch is exhaustive over the enum and a
      // future member cannot be added without the compiler objecting here.
      throw new ValidationError('An asset with method NONE has no depreciation schedule');

    default: {
      const exhaustive: never = terms.method;
      throw new ValidationError(`Unknown depreciation method: ${String(exhaustive)}`);
    }
  }
}

function clamp(value: Prisma.Decimal, low: Prisma.Decimal, high: Prisma.Decimal): Prisma.Decimal {
  if (value.lessThan(low)) return low;
  if (value.greaterThan(high)) return high;
  return value;
}

/** Money: two decimal places, always DOWN. See the header for the proof
 * that flooring rather than rounding is what keeps the final period
 * positive. */
function floor2(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, Decimal.ROUND_FLOOR);
}

/** Units: four decimal places (the column's precision), always DOWN, for
 * the same reason — the final period absorbs the residue and must not be
 * asked to absorb a negative one. */
function floor4(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(4, Decimal.ROUND_FLOOR);
}

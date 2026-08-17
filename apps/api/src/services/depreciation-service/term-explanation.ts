import type { Asset } from '@prisma/client';
import { resolveTerm } from './schedule.js';
import type { TermExplanation } from './types.js';

/**
 * TR-DEP-02 and FR-121: "Amortization over the **shorter** of the two
 * lives, straight-line, **with the system stating which life governs and
 * why**."
 *
 * ── The requirement is about explaining, not computing ─────────────────
 *
 * `resolveTerm` already returns the shorter life and which one it was.
 * That satisfies the arithmetic completely and satisfies FR-121 not at
 * all. "Amortized over 60 months" is a figure; "amortized over 60 months
 * because the licence expires then, even though we expect to keep using it
 * for eight years" is the requirement. The difference is what a founder
 * needs in order to notice that somebody typed the licence term wrong.
 *
 * So this returns the sentence, and the API sends it. It is NOT built in
 * the web layer, for the same reason TR-TXN-03 generates the plain-language
 * confirmation from the posted entry rather than the form: an explanation
 * assembled next to the thing it explains cannot drift from it, and one
 * assembled in a different codebase eventually does.
 *
 * ── Months, not years ──────────────────────────────────────────────────
 *
 * The whole engine is month-granular, so the sentence says months and adds
 * the year equivalent in brackets only when the term divides evenly. A
 * term of 38 months rendered as "3.2 years" would invite somebody to
 * multiply 3.2 by 12 and get 38.4.
 */
export function explainTerm(
  asset: Pick<Asset, 'usefulLifeMonths' | 'legalLifeMonths' | 'assetClass' | 'depreciationMethod'>,
): TermExplanation {
  const { months, governingLife } = resolveTerm(asset.usefulLifeMonths, asset.legalLifeMonths);
  const word = asset.assetClass === 'INTANGIBLE' ? 'Amortized' : 'Depreciated';

  return {
    months,
    governedBy: governingLife,
    usefulLifeMonths: asset.usefulLifeMonths,
    legalLifeMonths: asset.legalLifeMonths,
    explanation: sentence(asset, word, months, governingLife),
  };
}

function sentence(
  asset: Pick<Asset, 'usefulLifeMonths' | 'legalLifeMonths' | 'depreciationMethod'>,
  word: string,
  months: number,
  governingLife: TermExplanation['governedBy'],
): string {
  if (asset.depreciationMethod === 'NONE') {
    return 'This asset does not depreciate. No schedule is generated and nothing will ever post against it.';
  }

  const term = describeMonths(months);

  if (asset.legalLifeMonths === null || asset.legalLifeMonths === undefined) {
    return `${word} over ${term}, its expected useful life.`;
  }

  const useful = describeMonths(asset.usefulLifeMonths);
  const legal = describeMonths(asset.legalLifeMonths);

  if (governingLife === 'LEGAL') {
    return (
      `${word} over ${term} — its LEGAL life — because legal protection expires before the ` +
      `business expects to stop benefiting from it (useful life ${useful}). The shorter of the two ` +
      `always governs: you cannot write an asset off over a period during which you have no right ` +
      `to use it.`
    );
  }

  if (governingLife === 'USEFUL') {
    return (
      `${word} over ${term} — its USEFUL life — because the business expects to stop benefiting ` +
      `from it before legal protection expires (legal life ${legal}). The shorter of the two always ` +
      `governs: writing it off over the legal term would spread the cost across years in which it ` +
      `is earning nothing.`
    );
  }

  return (
    `${word} over ${term}. Its legal life and its expected useful life are the same, so neither ` +
    `one governs over the other and the term is the same figure either way.`
  );
}

/** "60 months (5 years)" when it divides evenly; "38 months" when it does
 * not — see the header for why no fractional year is ever printed. */
function describeMonths(months: number): string {
  const plural = months === 1 ? 'month' : 'months';
  if (months % 12 === 0) {
    const years = months / 12;
    return `${months} ${plural} (${years} ${years === 1 ? 'year' : 'years'})`;
  }
  return `${months} ${plural}`;
}

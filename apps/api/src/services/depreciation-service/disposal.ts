import { Prisma } from '@prisma/client';
import type { DisposalPreviewLine } from './types.js';

const { Decimal } = Prisma;

export interface DisposalArithmetic {
  cost: Prisma.Decimal;
  accumulatedDepreciation: Prisma.Decimal;
  netBookValue: Prisma.Decimal;
  proceeds: Prisma.Decimal;
  gainLoss: Prisma.Decimal;
  outcome: 'GAIN' | 'LOSS' | 'NEITHER';
  lines: DisposalPreviewLine[];
  reasoning: string[];
}

/**
 * TR-DEP-03 / FR-115 — the disposal, computed once and used twice.
 *
 * ── Why this is a pure function in its own file ────────────────────────
 *
 * Two callers need this arithmetic: `AssetRegisterService.disposeAsset`,
 * which posts it, and `DepreciationService.previewDisposal`, which shows
 * it. If they computed it separately the preview could disagree with the
 * posting — and the ONE thing FR-115 asks for beyond the number is that
 * the founder be shown the reasoning BEFORE committing to it. A preview
 * that can differ from what posts is worse than no preview.
 *
 * ── The entry, and why the gain or loss is a residual ──────────────────
 *
 * TR-DEP-03 specifies the shape exactly:
 *
 *     Dr Money location            proceeds
 *     Dr Accumulated Depreciation  its FULL balance for this asset
 *     Cr Fixed Assets              the asset at FULL cost
 *     Cr Gain / Dr Loss            whatever balances the entry
 *
 * The direction of the last line is DERIVED from what makes the entry
 * balance rather than decided by comparing two numbers. Those come to the
 * same answer, and the derivation is the one the source book calls the
 * easiest way to think about it — which is why the preview shows the
 * reasoning rather than only the result.
 *
 * Note what is measured against what. Gain or loss is `proceeds −
 * NET BOOK VALUE`, never `proceeds − cost`. This code used to do the
 * latter (Document 5 AUD-07), and it was right only while accumulated
 * depreciation was zero — which it was, right up until this module. A van
 * bought for 40,000, depreciated by 15,000 and sold for 30,000 is a
 * 5,000 GAIN; the old rule called it a 10,000 loss.
 *
 * ── Zero is its own outcome ────────────────────────────────────────────
 *
 * A sale at exactly book value produces NO fourth line. Not a zero-amount
 * gain line — no line. The posting gateway rejects a line with a zero
 * debit and a zero credit (V-02), and an entry that says "gain: 0.00" also
 * says something slightly false: there was no gain, not a gain of nothing.
 */
export function computeDisposal(
  cost: Prisma.Decimal,
  accumulatedDepreciation: Prisma.Decimal,
  proceeds: Prisma.Decimal,
): DisposalArithmetic {
  const netBookValue = cost.minus(accumulatedDepreciation);
  const gainLoss = proceeds.minus(netBookValue);
  const outcome = gainLoss.greaterThan(0) ? 'GAIN' : gainLoss.lessThan(0) ? 'LOSS' : 'NEITHER';

  const lines: DisposalPreviewLine[] = [];
  if (proceeds.greaterThan(0)) {
    lines.push({ label: 'Money received', side: 'DEBIT', amount: proceeds });
  }
  if (accumulatedDepreciation.greaterThan(0)) {
    lines.push({
      label: 'Accumulated depreciation removed',
      side: 'DEBIT',
      amount: accumulatedDepreciation,
    });
  }
  lines.push({ label: 'Asset removed at cost', side: 'CREDIT', amount: cost });
  if (outcome === 'GAIN') {
    lines.push({ label: 'Gain on disposal', side: 'CREDIT', amount: gainLoss });
  } else if (outcome === 'LOSS') {
    lines.push({ label: 'Loss on disposal', side: 'DEBIT', amount: gainLoss.abs() });
  }

  return {
    cost,
    accumulatedDepreciation,
    netBookValue,
    proceeds,
    gainLoss,
    outcome,
    lines,
    reasoning: explain(cost, accumulatedDepreciation, netBookValue, proceeds, gainLoss, outcome),
  };
}

/**
 * FR-115's "with that reasoning shown". Four sentences, each stating one
 * step, in the order a person would work it out — deliberately not one
 * paragraph, so the UI can render them as steps and a reader can find the
 * step they disagree with.
 *
 * The amounts are `toFixed(2)` rather than locale-formatted: this string
 * crosses the API boundary, and formatting money for a human is the web
 * layer's job (`formatMoney`), not something to be baked into a sentence
 * the API hands over.
 */
function explain(
  cost: Prisma.Decimal,
  accumulated: Prisma.Decimal,
  netBookValue: Prisma.Decimal,
  proceeds: Prisma.Decimal,
  gainLoss: Prisma.Decimal,
  outcome: 'GAIN' | 'LOSS' | 'NEITHER',
): string[] {
  const steps = [
    `You paid ${cost.toFixed(2)} for it.`,
    accumulated.greaterThan(0)
      ? `${accumulated.toFixed(2)} of that has already been written off as depreciation.`
      : 'None of that has been written off as depreciation yet.',
    `So on the books it is worth ${netBookValue.toFixed(2)} today.`,
  ];

  if (outcome === 'GAIN') {
    steps.push(
      `You are receiving ${proceeds.toFixed(2)}, which is ${gainLoss.toFixed(2)} more than it was worth on the books — that difference is a gain.`,
    );
  } else if (outcome === 'LOSS') {
    steps.push(
      `You are receiving ${proceeds.toFixed(2)}, which is ${gainLoss.abs().toFixed(2)} less than it was worth on the books — that difference is a loss.`,
    );
  } else {
    steps.push(
      `You are receiving exactly ${proceeds.toFixed(2)}, its book value, so there is neither a gain nor a loss to record.`,
    );
  }

  steps.push(
    'The gain or loss is not chosen — it is whatever amount makes the entry balance once the money, the depreciation and the cost are all removed.',
  );

  return steps;
}

/** Zero, as a Decimal, for callers that need a starting point. Spelled
 * here so the disposal path never constructs one inline and no caller has
 * to remember that `new Decimal(0)` and `new Decimal('0.00')` compare
 * equal. */
export const ZERO = new Decimal(0);

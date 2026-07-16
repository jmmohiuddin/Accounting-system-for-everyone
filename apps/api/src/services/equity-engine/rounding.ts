import { Prisma } from '@prisma/client';

const { Decimal } = Prisma;

export interface ProfitLossSplit {
  /** Each founder's exact 50% share, floored to the nearest paisa. Both
   * founders always receive the identical amount — the split is symmetric
   * by construction, never independently rounded per founder. */
  eachFounderShare: Prisma.Decimal;
  /** Always >= 0 (see proof in the module doc below). Posts to Retained
   * Earnings (account 3300) as a credit — never to either founder. */
  retainedEarningsResidual: Prisma.Decimal;
}

/**
 * AR-09 (Architecture §5): splits a net Profit or Loss Allocation amount
 * 50/50 between the two founders. Each share is rounded DOWN (floored) to
 * the nearest paisa; any residual left over posts to Retained Earnings
 * (3300), never to either founder.
 *
 * Why this is a pure, standalone function rather than inline in the Equity
 * Engine's allocation method: it needs no database access at all — it is
 * exact-decimal arithmetic over a single input — so it can be fully
 * unit-tested (see rounding.test.ts) independently of Phase 1A's live-
 * database blocker, and reused identically by both the profit and loss
 * cases (see the sign proof below).
 *
 * Correctness proof (why residual is always between 0 and exactly one
 * paisa, and why the same formula is correct for both profit and loss):
 *
 *   netAmount is always an exact multiple of 0.01 (currency, never a
 *   fraction of a paisa — Architecture AR-07). half = netAmount / 2 is
 *   therefore always either:
 *     (a) an exact multiple of 0.01 (netAmount had an even number of
 *         paisa) — flooring changes nothing, residual = 0, or
 *     (b) exactly N.NN5 (netAmount had an odd number of paisa) — flooring
 *         to 2 decimal places (toward -Infinity) drops exactly 0.005,
 *         so eachFounderShare = half - 0.005, distributed = netAmount -
 *         0.01, and residual = netAmount - distributed = exactly 0.01.
 *
 *   There is no third case, so residual is always exactly 0 or exactly
 *   0.01 (Architecture's own "never more than 1 paisa") — for BOTH signs,
 *   because ROUND_FLOOR is applied consistently (toward -Infinity) rather
 *   than "toward zero": for a loss (negative netAmount), flooring makes
 *   each founder's share slightly MORE negative (they absorb marginally
 *   more of the loss, never less), and the residual — always computed as
 *   netAmount minus what was actually distributed — always comes out
 *   non-negative, so it always posts as a CREDIT to Retained Earnings
 *   (increasing equity slightly) regardless of whether the period was
 *   profitable. This matches the plain-English rule exactly: founders'
 *   shares round down, Retained Earnings absorbs whatever that rounding
 *   leaves over.
 */
export function splitProfitOrLoss50_50(
  netAmount: Prisma.Decimal | string | number,
): ProfitLossSplit {
  const net = netAmount instanceof Decimal ? netAmount : new Decimal(netAmount);
  const half = net.dividedBy(2);
  const eachFounderShare = half.toDecimalPlaces(2, Decimal.ROUND_FLOOR);
  const distributed = eachFounderShare.times(2);
  const retainedEarningsResidual = net.minus(distributed);

  return { eachFounderShare, retainedEarningsResidual };
}

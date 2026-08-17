import { Prisma } from '@prisma/client';
import { addFigures, figureOf, sumFigures, zeroFigure } from '../statement-support.js';
import type { StatementFigure } from '../types.js';
import type { CashFlowActivity, CashFlowLine, CashFlowSection } from './types.js';

/**
 * The plumbing both presentations share: accumulating signed cash amounts
 * per account, and turning a current column and a comparative column into
 * the `StatementFigure`s every statement in this codebase is made of.
 *
 * Deliberately holds no accounting: it knows nothing about activities,
 * classifications or which side of an entry a figure came from. Each
 * presentation derives its own numbers and hands them here only to be
 * shaped, which is what lets the two derivations stay genuinely
 * independent while still producing rows that look alike on the page.
 */

export const ZERO = new Prisma.Decimal(0);

/** What a line needs to identify itself, kept beside the amounts so a
 * bucket that appears only in the comparative column still renders with a
 * name. */
export interface LineIdentity {
  accountId: string | null;
  accountCode: string | null;
  label: string;
}

/** One period's worth of signed cash amounts, keyed however the caller
 * chooses — by account id for a real account, by a fixed string for a
 * derived line such as net income. */
export type AmountsByKey = Map<string, Prisma.Decimal>;

export function addAmount(into: AmountsByKey, key: string, amount: Prisma.Decimal): void {
  into.set(key, (into.get(key) ?? ZERO).plus(amount));
}

export function totalOf(amounts: AmountsByKey): Prisma.Decimal {
  let total = ZERO;
  for (const amount of amounts.values()) total = total.plus(amount);
  return total;
}

/**
 * Lines from a current column and an optional comparative one.
 *
 * A key present in only one of the two columns still produces a line, with
 * zero in the column it is missing from. That is the honest reading: an
 * account that took cash last period and none this period is a change worth
 * seeing, and dropping the row would leave the variance column with nothing
 * to explain itself against.
 *
 * ORDER is receipts first, then payments, each by size, with the account
 * code as the tie-break. A cash flow section is read for what dominates it,
 * and a chart-of-accounts ordering buries the largest movement wherever its
 * code happens to sort. The tie-break is what makes the order deterministic
 * — two lines of the same amount must not swap places between two runs of
 * the same report.
 */
export function linesFrom(
  identities: Map<string, LineIdentity>,
  current: AmountsByKey,
  comparative: AmountsByKey | null,
): CashFlowLine[] {
  const keys = new Set([...current.keys(), ...(comparative ? comparative.keys() : [])]);

  const lines: CashFlowLine[] = [];
  for (const key of keys) {
    const identity = identities.get(key);
    if (!identity) continue;
    const amount = current.get(key) ?? ZERO;
    const comparativeAmount = comparative ? (comparative.get(key) ?? ZERO) : null;
    if (amount.isZero() && (comparativeAmount?.isZero() ?? true)) continue;
    lines.push({ ...identity, figure: figureOf(amount, comparativeAmount) });
  }

  return lines.sort((a, b) => {
    const left = a.figure.amount;
    const right = b.figure.amount;
    const leftIsReceipt = left.greaterThan(0);
    const rightIsReceipt = right.greaterThan(0);
    if (leftIsReceipt !== rightIsReceipt) return leftIsReceipt ? -1 : 1;
    const bySize = right.abs().comparedTo(left.abs());
    if (bySize !== 0) return bySize;
    return (a.accountCode ?? a.label).localeCompare(b.accountCode ?? b.label);
  });
}

/**
 * A section, totalled from every line INCLUDING the zero ones `linesFrom`
 * dropped — which is why the total is computed from the raw amount maps
 * rather than from the rendered lines. A dropped zero cannot change a
 * total, and computing the total the other way round would make that a
 * property of the filter rather than of the arithmetic.
 */
export function sectionOf(params: {
  activity: CashFlowActivity;
  title: string;
  identities: Map<string, LineIdentity>;
  current: AmountsByKey;
  comparative: AmountsByKey | null;
  note?: string | null;
}): CashFlowSection {
  return {
    activity: params.activity,
    title: params.title,
    lines: linesFrom(params.identities, params.current, params.comparative),
    total: figureOf(
      totalOf(params.current),
      params.comparative ? totalOf(params.comparative) : null,
    ),
    note: params.note ?? null,
  };
}

/** A single derived line with no account behind it — net income, a
 * subtotal, an adjustment block. */
export function derivedLine(label: string, figure: StatementFigure): CashFlowLine {
  return { accountId: null, accountCode: null, label, figure };
}

export function sumSections(sections: CashFlowSection[], hasComparative: boolean): StatementFigure {
  return sumFigures(
    sections.map((section) => section.total),
    hasComparative,
  );
}

export function addAll(figures: StatementFigure[], hasComparative: boolean): StatementFigure {
  return figures.reduce<StatementFigure>(addFigures, zeroFigure(hasComparative));
}

import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  buildCloseDistributionLines,
  buildCloseExpenseLines,
  buildCloseIncomeSummaryLines,
  buildCloseRevenueLines,
  buildClosingPlan,
  distributionOf,
} from '../../../src/services/close-service/closing-entries.js';
import type {
  OwnerDrawingsMovement,
  TemporaryAccountMovement,
} from '../../../src/services/close-service/types.js';

/**
 * The four closing steps, tested as arithmetic — no database, no
 * transaction, no resolver. Same reasoning as
 * equity-engine/rounding.pure.test.ts: the sum that decides where a
 * period's profit lands should be provable directly, not only through a
 * scenario that could pass for the wrong reason.
 *
 * Every case below states the expected DEBITS AND CREDITS explicitly.
 * Arrow notation is banned here for the same reason it is banned in the
 * production module: two of the four steps invert between its two readings.
 */

const IS = 'income-summary-account';
const RE = 'retained-earnings-account';

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

function creditNormal(accountId: string, normalMovement: string): TemporaryAccountMovement {
  return {
    accountId,
    code: accountId,
    name: accountId,
    normalMovement: d(normalMovement),
    debitNormal: false,
  };
}

function debitNormal(accountId: string, normalMovement: string): TemporaryAccountMovement {
  return {
    accountId,
    code: accountId,
    name: accountId,
    normalMovement: d(normalMovement),
    debitNormal: true,
  };
}

function drawings(
  accountId: string,
  founderId: string,
  movement: TemporaryAccountMovement,
): OwnerDrawingsMovement {
  return { ...movement, founderId, distribution: distributionOf(movement) };
}

/** Every closing entry must balance — Trigger 1 (BR-01) would reject it
 * otherwise, and an unbalanced closing entry is the one failure that would
 * take the whole close down at COMMIT rather than at the assertion. */
function assertBalanced(lines: { debit?: unknown; credit?: unknown }[]): void {
  const total = (key: 'debit' | 'credit') =>
    lines.reduce(
      (sum, line) => sum.plus(new Prisma.Decimal((line[key] as string | number | undefined) ?? 0)),
      d('0'),
    );
  expect(total('debit').toFixed(2)).toBe(total('credit').toFixed(2));
}

describe('closing entries — step 1: close revenue', () => {
  it('DEBITS each revenue account at its balance and CREDITS Income Summary', () => {
    const lines = buildCloseRevenueLines(
      [creditNormal('rev-a', '300000.00'), creditNormal('rev-b', '100000.00')],
      IS,
    );

    expect(lines).toEqual([
      { accountId: 'rev-a', debit: d('300000.00') },
      { accountId: 'rev-b', debit: d('100000.00') },
      { accountId: IS, credit: d('400000.00') },
    ]);
    assertBalanced(lines);
  });

  it('CREDITS a contra-revenue account, because its balance is negative in revenue terms', () => {
    // 4910 Sales Returns is REVENUE-typed and carries a DEBIT balance. The
    // literal reading of "debit each revenue account at its balance" is a
    // debit of -25,000, which is a credit of 25,000 — and the sign, not a
    // special case, is what produces it.
    const lines = buildCloseRevenueLines(
      [creditNormal('rev-a', '400000.00'), creditNormal('sales-returns', '-25000.00')],
      IS,
    );

    expect(lines).toEqual([
      { accountId: 'rev-a', debit: d('400000.00') },
      { accountId: 'sales-returns', credit: d('25000.00') },
      { accountId: IS, credit: d('375000.00') },
    ]);
    assertBalanced(lines);
  });

  it('omits zero-movement accounts entirely — a zero line is not a line', () => {
    const lines = buildCloseRevenueLines(
      [creditNormal('rev-a', '0.00'), creditNormal('rev-b', '50.00')],
      IS,
    );
    expect(lines).toEqual([
      { accountId: 'rev-b', debit: d('50.00') },
      { accountId: IS, credit: d('50.00') },
    ]);
  });

  it('posts no Income Summary line when the revenue accounts net to zero against each other', () => {
    const lines = buildCloseRevenueLines(
      [creditNormal('rev-a', '25000.00'), creditNormal('sales-returns', '-25000.00')],
      IS,
    );
    expect(lines).toEqual([
      { accountId: 'rev-a', debit: d('25000.00') },
      { accountId: 'sales-returns', credit: d('25000.00') },
    ]);
    assertBalanced(lines);
  });

  it('produces nothing at all for a period with no revenue', () => {
    expect(buildCloseRevenueLines([creditNormal('rev-a', '0.00')], IS)).toEqual([]);
  });
});

describe('closing entries — step 2: close expenses', () => {
  it('DEBITS Income Summary and CREDITS each expense account at its balance', () => {
    const lines = buildCloseExpenseLines(
      [debitNormal('exp-a', '150000.00'), debitNormal('exp-b', '75000.00')],
      IS,
    );

    expect(lines).toEqual([
      { accountId: IS, debit: d('225000.00') },
      { accountId: 'exp-a', credit: d('150000.00') },
      { accountId: 'exp-b', credit: d('75000.00') },
    ]);
    assertBalanced(lines);
  });

  it('DEBITS an expense account carrying a credit balance (a net refund)', () => {
    const lines = buildCloseExpenseLines(
      [debitNormal('exp-a', '150000.00'), debitNormal('exp-refund', '-10000.00')],
      IS,
    );
    expect(lines).toEqual([
      { accountId: IS, debit: d('140000.00') },
      { accountId: 'exp-a', credit: d('150000.00') },
      { accountId: 'exp-refund', debit: d('10000.00') },
    ]);
    assertBalanced(lines);
  });
});

describe('closing entries — step 3: close Income Summary into Retained Earnings', () => {
  it('3a, a PROFIT: DEBITS Income Summary and CREDITS Retained Earnings', () => {
    const lines = buildCloseIncomeSummaryLines(d('150000.00'), IS, RE);
    expect(lines).toEqual([
      { accountId: IS, debit: d('150000.00') },
      { accountId: RE, credit: d('150000.00') },
    ]);
    assertBalanced(lines);
  });

  it('3b, a LOSS: DEBITS Retained Earnings and CREDITS Income Summary — the exact inverse', () => {
    const lines = buildCloseIncomeSummaryLines(d('-150000.00'), IS, RE);
    expect(lines).toEqual([
      { accountId: IS, credit: d('150000.00') },
      { accountId: RE, debit: d('150000.00') },
    ]);
    assertBalanced(lines);
  });

  it('breaks even: no entry at all', () => {
    expect(buildCloseIncomeSummaryLines(d('0.00'), IS, RE)).toEqual([]);
  });
});

describe('closing entries — step 4: close distributions', () => {
  it("DEBITS Retained Earnings and CREDITS each owner's Drawings account", () => {
    // N-FOS's OWNER_DRAWINGS accounts are CREDIT-normal (they are the
    // per-founder Profit Share accounts), so a withdrawal leaves them with a
    // NEGATIVE normal balance. The distribution is still +40,000.
    const maruf = drawings(
      'drawings-maruf',
      'founder-maruf',
      creditNormal('drawings-maruf', '-40000.00'),
    );
    const mohiuddin = drawings(
      'drawings-mohiuddin',
      'founder-mohiuddin',
      creditNormal('drawings-mohiuddin', '-10000.00'),
    );

    expect(maruf.distribution.toFixed(2)).toBe('40000.00');

    const lines = buildCloseDistributionLines([maruf, mohiuddin], RE);
    expect(lines).toEqual([
      { accountId: RE, debit: d('50000.00') },
      { accountId: 'drawings-maruf', credit: d('40000.00'), founderId: 'founder-maruf' },
      { accountId: 'drawings-mohiuddin', credit: d('10000.00'), founderId: 'founder-mohiuddin' },
    ]);
    assertBalanced(lines);
  });

  it('produces the IDENTICAL entry for a textbook DEBIT-normal Drawings account', () => {
    // The sign is derived from the account's type, never assumed. A
    // debit-normal contra-equity Drawings account holding the same 40,000
    // withdrawal has a POSITIVE normal balance — and must still be credited
    // 40,000 against a 40,000 debit to Retained Earnings. If this engine
    // assumed either convention, it would invert every distribution under
    // the other one, and INV-09 would fail for a correct close.
    const textbook = drawings(
      'drawings-textbook',
      'founder-x',
      debitNormal('drawings-textbook', '40000.00'),
    );
    expect(textbook.distribution.toFixed(2)).toBe('40000.00');

    expect(buildCloseDistributionLines([textbook], RE)).toEqual([
      { accountId: RE, debit: d('40000.00') },
      { accountId: 'drawings-textbook', credit: d('40000.00'), founderId: 'founder-x' },
    ]);
  });

  it('no distributions: no entry', () => {
    const none = drawings('drawings-a', 'founder-a', creditNormal('drawings-a', '0.00'));
    expect(buildCloseDistributionLines([none], RE)).toEqual([]);
  });
});

describe('closing plan totals', () => {
  it('nets contra-revenue out of revenue and computes net income as revenue less expense', () => {
    const plan = buildClosingPlan(
      [creditNormal('rev-a', '400000.00'), creditNormal('sales-returns', '-25000.00')],
      [
        debitNormal('exp-a', '150000.00'),
        debitNormal('exp-b', '45000.00'),
        debitNormal('exp-c', '30000.00'),
      ],
      [drawings('drawings-maruf', 'founder-maruf', creditNormal('drawings-maruf', '-40000.00'))],
    );

    expect(plan.totalRevenue.toFixed(2)).toBe('375000.00');
    expect(plan.totalExpense.toFixed(2)).toBe('225000.00');
    expect(plan.netIncome.toFixed(2)).toBe('150000.00');
    expect(plan.totalDistributions.toFixed(2)).toBe('40000.00');

    // INV-09, in the only direction that is true:
    //   ΔRetained Earnings = Net Income − Distributions
    expect(plan.netIncome.minus(plan.totalDistributions).toFixed(2)).toBe('110000.00');
    // And its equivalent restatement, which is the form the docs got wrong
    // once: Net Income = ΔRetained Earnings + Distributions.
    expect(d('110000.00').plus(plan.totalDistributions).toFixed(2)).toBe(plan.netIncome.toFixed(2));
  });

  it('reports a loss as a negative net income', () => {
    const plan = buildClosingPlan(
      [creditNormal('rev-a', '10000.00')],
      [debitNormal('exp-a', '25000.00')],
      [],
    );
    expect(plan.netIncome.toFixed(2)).toBe('-15000.00');
  });
});

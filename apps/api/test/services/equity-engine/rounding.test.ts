import { describe, it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import { splitProfitOrLoss50_50 } from '../../../src/services/equity-engine/rounding.js';

const { Decimal } = Prisma;

describe('splitProfitOrLoss50_50 (AR-09)', () => {
  it('splits an evenly-divisible profit with zero residual', () => {
    const { eachFounderShare, retainedEarningsResidual } = splitProfitOrLoss50_50('800000.00');
    expect(eachFounderShare.toFixed(2)).toBe('400000.00');
    expect(retainedEarningsResidual.toFixed(2)).toBe('0.00');
  });

  it('reproduces the Architecture §7.1 worked example exactly (Example C)', () => {
    // Revenue 1,000,000, Expense 200,000 -> Net Profit 800,000 -> 400,000/400,000.
    const net = new Decimal('1000000.00').minus('200000.00');
    const { eachFounderShare, retainedEarningsResidual } = splitProfitOrLoss50_50(net);
    expect(eachFounderShare.toFixed(2)).toBe('400000.00');
    expect(retainedEarningsResidual.toFixed(2)).toBe('0.00');
  });

  it('floors each share and routes exactly 1 paisa residual to Retained Earnings on odd-paisa profit', () => {
    const { eachFounderShare, retainedEarningsResidual } = splitProfitOrLoss50_50('1000.01');
    expect(eachFounderShare.toFixed(2)).toBe('500.00');
    expect(retainedEarningsResidual.toFixed(2)).toBe('0.01');
    // Total distributed + residual must reconstruct the original net exactly.
    expect(eachFounderShare.times(2).plus(retainedEarningsResidual).toFixed(2)).toBe('1000.01');
  });

  it('handles an evenly-divisible loss with zero residual, going negative for both founders', () => {
    const { eachFounderShare, retainedEarningsResidual } = splitProfitOrLoss50_50('-800000.00');
    expect(eachFounderShare.toFixed(2)).toBe('-400000.00');
    expect(retainedEarningsResidual.toFixed(2)).toBe('0.00');
  });

  it('floors each share toward -Infinity on an odd-paisa loss, residual still posts as a positive credit', () => {
    const { eachFounderShare, retainedEarningsResidual } = splitProfitOrLoss50_50('-0.01');
    // half = -0.005; ROUND_FLOOR takes it further negative, not toward zero.
    expect(eachFounderShare.toFixed(2)).toBe('-0.01');
    expect(retainedEarningsResidual.toFixed(2)).toBe('0.01');
    expect(eachFounderShare.times(2).plus(retainedEarningsResidual).toFixed(2)).toBe('-0.01');
  });

  it('residual is never negative and never exceeds 1 paisa, across a spread of odd/even amounts', () => {
    const samples = [
      '0.01',
      '0.02',
      '0.03',
      '-0.01',
      '-0.03',
      '333333.33',
      '-333333.33',
      '99999999.99',
      '-99999999.99',
    ];
    for (const sample of samples) {
      const { retainedEarningsResidual } = splitProfitOrLoss50_50(sample);
      expect(retainedEarningsResidual.greaterThanOrEqualTo(0)).toBe(true);
      expect(retainedEarningsResidual.lessThanOrEqualTo('0.01')).toBe(true);
    }
  });

  it('a true zero net amount produces zero for both founders and zero residual', () => {
    const { eachFounderShare, retainedEarningsResidual } = splitProfitOrLoss50_50('0.00');
    expect(eachFounderShare.toFixed(2)).toBe('0.00');
    expect(retainedEarningsResidual.toFixed(2)).toBe('0.00');
  });

  it('accepts a number or a Decimal input identically to a string', () => {
    const fromString = splitProfitOrLoss50_50('1000.01');
    const fromDecimal = splitProfitOrLoss50_50(new Decimal('1000.01'));
    expect(fromString.eachFounderShare.equals(fromDecimal.eachFounderShare)).toBe(true);
    expect(fromString.retainedEarningsResidual.equals(fromDecimal.retainedEarningsResidual)).toBe(
      true,
    );
  });
});

import { describe, it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  debitNormalLine,
  creditNormalLine,
} from '../../../src/services/shared/signed-amount-line.js';

describe('debitNormalLine', () => {
  it('a positive signed amount becomes a debit', () => {
    const line = debitNormalLine('acct-1', new Prisma.Decimal('100.00'));
    expect(new Prisma.Decimal(line.debit ?? 0).toFixed(2)).toBe('100.00');
    expect(new Prisma.Decimal(line.credit ?? 0).toFixed(2)).toBe('0.00');
  });

  it('a negative signed amount becomes a credit of the absolute value', () => {
    const line = debitNormalLine('acct-1', new Prisma.Decimal('-100.00'));
    expect(new Prisma.Decimal(line.debit ?? 0).toFixed(2)).toBe('0.00');
    expect(new Prisma.Decimal(line.credit ?? 0).toFixed(2)).toBe('100.00');
  });

  it('passes through moneyAccountId/founderId extras', () => {
    const line = debitNormalLine('acct-1', new Prisma.Decimal('5.00'), {
      moneyAccountId: 'm1',
      founderId: 'f1',
    });
    expect(line.moneyAccountId).toBe('m1');
    expect(line.founderId).toBe('f1');
  });
});

describe('creditNormalLine', () => {
  it('a positive signed amount becomes a credit', () => {
    const line = creditNormalLine('acct-1', new Prisma.Decimal('100.00'));
    expect(new Prisma.Decimal(line.credit ?? 0).toFixed(2)).toBe('100.00');
    expect(new Prisma.Decimal(line.debit ?? 0).toFixed(2)).toBe('0.00');
  });

  it('a negative signed amount becomes a debit of the absolute value', () => {
    const line = creditNormalLine('acct-1', new Prisma.Decimal('-100.00'));
    expect(new Prisma.Decimal(line.credit ?? 0).toFixed(2)).toBe('0.00');
    expect(new Prisma.Decimal(line.debit ?? 0).toFixed(2)).toBe('100.00');
  });

  it('debitNormalLine and creditNormalLine are exact opposites for the same signed amount', () => {
    const amount = new Prisma.Decimal('250.00');
    const debitSide = debitNormalLine('a', amount);
    const creditSide = creditNormalLine('a', amount);
    expect(
      new Prisma.Decimal(debitSide.debit ?? 0).equals(new Prisma.Decimal(creditSide.credit ?? 0)),
    ).toBe(true);
  });
});

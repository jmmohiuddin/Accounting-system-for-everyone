import { describe, it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import { toIsoString, toMoneyString } from '../../src/api-contracts/common.js';

describe('toMoneyString', () => {
  it('pads a whole number to 2 decimal places (never bare "100000")', () => {
    expect(toMoneyString(new Prisma.Decimal('100000'))).toBe('100000.00');
  });

  it('preserves exact cents', () => {
    expect(toMoneyString(new Prisma.Decimal('12345.67'))).toBe('12345.67');
  });

  it('formats a negative balance with a leading minus, not parentheses or absolute value', () => {
    expect(toMoneyString(new Prisma.Decimal('-500.00'))).toBe('-500.00');
  });

  it('defaults null/undefined to "0.00" rather than throwing', () => {
    expect(toMoneyString(null)).toBe('0.00');
    expect(toMoneyString(undefined)).toBe('0.00');
  });

  it('rounds to 2dp using the Decimal default rounding, never floating-point drift', () => {
    // Exact decimal input with more than 2dp shouldn't happen from the
    // ledger (Architecture: NUMERIC(18,2)), but the function must still
    // behave predictably if ever given one.
    expect(toMoneyString(new Prisma.Decimal('10.005'))).toBe('10.01');
  });
});

describe('toIsoString', () => {
  it('produces a standard ISO 8601 string', () => {
    const date = new Date('2026-01-15T10:30:00.000Z');
    expect(toIsoString(date)).toBe('2026-01-15T10:30:00.000Z');
  });
});

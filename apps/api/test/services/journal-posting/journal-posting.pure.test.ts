import { describe, it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  validateLines,
  negateLines,
} from '../../../src/services/journal-posting/journal-posting.service.js';

/**
 * DB-independent — proves the input-level validation and reversal-line
 * negation logic (defense-in-depth only; DB triggers remain authoritative).
 * The actual posting behaviour (post/reverse against a real database) is
 * covered separately by journal-posting.service.test.ts, gated behind
 * isLiveDatabaseAvailable().
 */
describe('validateLines', () => {
  it('accepts a balanced two-line entry', () => {
    expect(() =>
      validateLines([
        { accountId: 'a', debit: '100.00' },
        { accountId: 'b', credit: '100.00' },
      ]),
    ).not.toThrow();
  });

  it('rejects an empty lines array', () => {
    expect(() => validateLines([])).toThrow(/at least one line/);
  });

  it('rejects an unbalanced entry', () => {
    expect(() =>
      validateLines([
        { accountId: 'a', debit: '100.00' },
        { accountId: 'b', credit: '99.99' },
      ]),
    ).toThrow(/do not balance/);
  });

  it('rejects a line with both debit and credit set', () => {
    expect(() => validateLines([{ accountId: 'a', debit: '10.00', credit: '10.00' }])).toThrow(
      /cannot have both/,
    );
  });

  it('rejects a line with neither debit nor credit set', () => {
    expect(() => validateLines([{ accountId: 'a' }])).toThrow(/non-zero debit or credit/);
  });

  it('rejects a negative debit or credit', () => {
    expect(() => validateLines([{ accountId: 'a', debit: '-5.00' }])).toThrow(/never be negative/);
  });

  it('balances across many lines, not just two', () => {
    expect(() =>
      validateLines([
        { accountId: 'a', debit: '400000.00' },
        { accountId: 'b', debit: '400000.00' },
        { accountId: 'c', credit: '800000.00' },
      ]),
    ).not.toThrow();
  });
});

describe('negateLines', () => {
  it('swaps debit and credit for a simple two-line entry', () => {
    const original = [
      {
        accountId: 'a',
        debit: new Prisma.Decimal('100.00'),
        credit: new Prisma.Decimal(0),
        moneyAccountId: 'm1',
        founderId: null,
      },
      {
        accountId: 'b',
        debit: new Prisma.Decimal(0),
        credit: new Prisma.Decimal('100.00'),
        moneyAccountId: null,
        founderId: 'f1',
      },
    ];

    const negated = negateLines(original);
    expect(negated).toHaveLength(2);
    const [negatedA, negatedB] = negated as [(typeof negated)[0], (typeof negated)[0]];
    const [originalA, originalB] = original as [(typeof original)[0], (typeof original)[0]];

    expect(negatedA.accountId).toBe('a');
    expect(new Prisma.Decimal(negatedA.debit ?? 0).toFixed(2)).toBe('0.00');
    expect(new Prisma.Decimal(negatedA.credit ?? 0).equals(originalA.debit)).toBe(true);
    expect(negatedA.moneyAccountId).toBe('m1');

    expect(negatedB.accountId).toBe('b');
    expect(new Prisma.Decimal(negatedB.debit ?? 0).equals(originalB.credit)).toBe(true);
    expect(new Prisma.Decimal(negatedB.credit ?? 0).toFixed(2)).toBe('0.00');
    expect(negatedB.founderId).toBe('f1');
  });

  it('negating a negated entry reconstructs the original balance impact', () => {
    const original = [
      {
        accountId: 'a',
        debit: new Prisma.Decimal('250.00'),
        credit: new Prisma.Decimal(0),
        moneyAccountId: null,
        founderId: null,
      },
    ];
    const onceNegated = negateLines(original);
    const twiceNegated = negateLines(
      onceNegated.map((l) => ({
        accountId: l.accountId,
        debit: new Prisma.Decimal(l.debit ?? 0),
        credit: new Prisma.Decimal(l.credit ?? 0),
        moneyAccountId: l.moneyAccountId ?? null,
        founderId: l.founderId ?? null,
      })),
    );
    expect(twiceNegated).toHaveLength(1);
    const [twiceNegatedA] = twiceNegated as [(typeof twiceNegated)[0]];
    expect(new Prisma.Decimal(twiceNegatedA.debit ?? 0).toFixed(2)).toBe('250.00');
    expect(new Prisma.Decimal(twiceNegatedA.credit ?? 0).toFixed(2)).toBe('0.00');
  });
});

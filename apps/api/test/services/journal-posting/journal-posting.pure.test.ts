import { describe, it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  validateLines,
  negateLines,
} from '../../../src/services/journal-posting/journal-posting.service.js';
import { captureThrown, expectUserFacingError } from '../../helpers/assert-error-copy.js';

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

  it('rejects an empty lines array, and says the rule is TWO lines (V-01)', () => {
    const error = captureThrown(() => validateLines([]));
    // The message states "at least two" while the condition is still
    // `=== 0` — see the note in journal-posting.service.ts. Pinning the
    // wording here is what stops the message drifting back to "at least
    // one" the next time someone reads the condition and not the rule.
    expectUserFacingError(error, {
      code: 'VALIDATION_ERROR',
      rule: 'V-01',
      mentions: ['at least two lines'],
    });
  });

  it('rejects an unbalanced entry (BR-01)', () => {
    const error = captureThrown(() =>
      validateLines([
        { accountId: 'a', debit: '100.00' },
        { accountId: 'b', credit: '99.99' },
      ]),
    );
    // Asserted on the rule id and on the FIGURES, not on the sentence: a
    // user who is told only "these do not balance" cannot find the line
    // that is wrong. The one paisa gap is the whole point of the example.
    expectUserFacingError(error, {
      code: 'VALIDATION_ERROR',
      rule: 'BR-01',
      mentions: ['৳ 100', '৳ 99.99', '৳ 0.01'],
    });
  });

  it('rejects a line with both debit and credit set', () => {
    const error = captureThrown(() =>
      validateLines([{ accountId: 'a', debit: '10.00', credit: '10.00' }]),
    );
    // No rule id on the shape checks — they have no BR of their own — so
    // what is pinned instead is that the message locates the offending row
    // for the user, and is fit to show them.
    expectUserFacingError(error, { code: 'VALIDATION_ERROR', mentions: ['Line 1'] });
  });

  it('rejects a line with neither debit nor credit set', () => {
    const error = captureThrown(() => validateLines([{ accountId: 'a' }]));
    expectUserFacingError(error, { code: 'VALIDATION_ERROR', mentions: ['Line 1'] });
  });

  it('rejects a negative debit or credit', () => {
    const error = captureThrown(() => validateLines([{ accountId: 'a', debit: '-5.00' }]));
    expectUserFacingError(error, { code: 'VALIDATION_ERROR', mentions: ['Line 1', 'negative'] });
  });

  it('numbers the offending line the way the user counts them, from one', () => {
    // 0-based indexing is an implementation detail leaking into copy: the
    // third row on screen is "Line 3", never "Line 2".
    const error = captureThrown(() =>
      validateLines([
        { accountId: 'a', debit: '10.00' },
        { accountId: 'b', credit: '10.00' },
        { accountId: 'c', debit: '5.00', credit: '5.00' },
      ]),
    );
    expectUserFacingError(error, { mentions: ['Line 3'] });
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

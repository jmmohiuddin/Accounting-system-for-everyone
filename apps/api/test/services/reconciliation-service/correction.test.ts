import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  buildCorrectedLines,
  copyLinesUnchanged,
  type ExistingJournalLine,
} from '../../../src/services/reconciliation-service/correction.js';

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

describe('buildCorrectedLines (WRONG_AMOUNT)', () => {
  it('scales a simple two-equal-line entry to the corrected amount, staying balanced', () => {
    const original: ExistingJournalLine[] = [
      {
        accountId: 'expense-acct',
        debit: d('500.00'),
        credit: d('0'),
        moneyAccountId: null,
        founderId: null,
      },
      {
        accountId: 'bank-acct',
        debit: d('0'),
        credit: d('500.00'),
        moneyAccountId: 'money-1',
        founderId: null,
      },
    ];

    const corrected = buildCorrectedLines(original, 'money-1', d('550.00'));

    expect(corrected[0]).toMatchObject({ accountId: 'expense-acct', debit: expect.any(Object) });
    expect((corrected[0]!.debit as Prisma.Decimal).toFixed(2)).toBe('550.00');
    expect((corrected[1]!.credit as Prisma.Decimal).toFixed(2)).toBe('550.00');
    // Still balanced: total debit === total credit.
    const totalDebit = corrected.reduce(
      (sum, l) => sum.plus(l.debit as Prisma.Decimal),
      new Prisma.Decimal(0),
    );
    const totalCredit = corrected.reduce(
      (sum, l) => sum.plus(l.credit as Prisma.Decimal),
      new Prisma.Decimal(0),
    );
    expect(totalDebit.equals(totalCredit)).toBe(true);
  });

  it('scales a symmetric Transfer (two money-account lines) correctly', () => {
    const original: ExistingJournalLine[] = [
      {
        accountId: 'bank-b',
        debit: d('500.00'),
        credit: d('0'),
        moneyAccountId: 'money-b',
        founderId: null,
      },
      {
        accountId: 'bank-a',
        debit: d('0'),
        credit: d('500.00'),
        moneyAccountId: 'money-a',
        founderId: null,
      },
    ];

    const corrected = buildCorrectedLines(original, 'money-a', d('550.00'));

    expect((corrected[0]!.debit as Prisma.Decimal).toFixed(2)).toBe('550.00');
    expect((corrected[1]!.credit as Prisma.Decimal).toFixed(2)).toBe('550.00');
  });

  it('preserves debit/credit direction — a credit-side money line stays credit-side', () => {
    const original: ExistingJournalLine[] = [
      {
        accountId: 'revenue-acct',
        debit: d('0'),
        credit: d('300.00'),
        moneyAccountId: null,
        founderId: null,
      },
      {
        accountId: 'bank-acct',
        debit: d('300.00'),
        credit: d('0'),
        moneyAccountId: 'money-1',
        founderId: null,
      },
    ];
    const corrected = buildCorrectedLines(original, 'money-1', d('275.00'));
    expect((corrected[1]!.debit as Prisma.Decimal).toFixed(2)).toBe('275.00');
    expect((corrected[1]!.credit as Prisma.Decimal).toFixed(2)).toBe('0.00');
  });

  it('throws if no line touches the given Money Account', () => {
    const original: ExistingJournalLine[] = [
      {
        accountId: 'expense-acct',
        debit: d('500.00'),
        credit: d('0'),
        moneyAccountId: null,
        founderId: null,
      },
    ];
    expect(() => buildCorrectedLines(original, 'money-1', d('550.00'))).toThrow();
  });

  it('throws rather than divide by zero when the original money line is zero', () => {
    const original: ExistingJournalLine[] = [
      {
        accountId: 'bank-acct',
        debit: d('0'),
        credit: d('0'),
        moneyAccountId: 'money-1',
        founderId: null,
      },
    ];
    expect(() => buildCorrectedLines(original, 'money-1', d('100.00'))).toThrow();
  });
});

describe('copyLinesUnchanged (WRONG_DATE)', () => {
  it('preserves every amount exactly — only the entry date changes (handled by the caller)', () => {
    const original: ExistingJournalLine[] = [
      {
        accountId: 'expense-acct',
        debit: d('500.00'),
        credit: d('0'),
        moneyAccountId: null,
        founderId: 'f1',
      },
      {
        accountId: 'bank-acct',
        debit: d('0'),
        credit: d('500.00'),
        moneyAccountId: 'money-1',
        founderId: null,
      },
    ];
    const copied = copyLinesUnchanged(original);
    expect(copied).toEqual([
      {
        accountId: 'expense-acct',
        debit: d('500.00'),
        credit: d('0'),
        moneyAccountId: undefined,
        founderId: 'f1',
      },
      {
        accountId: 'bank-acct',
        debit: d('0'),
        credit: d('500.00'),
        moneyAccountId: 'money-1',
        founderId: undefined,
      },
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import {
  CURRENCY_SYMBOL,
  NOT_MEANINGFUL,
  directionFromAmount,
  formatMoney,
  formatMoneyPlain,
  formatPercent,
  formatRatio,
  formatSignedMoney,
  groupDigitsBD,
} from './format-money.js';

/**
 * The numeric typography rules from Document 8 §4.2. Every one of them is
 * load-bearing rather than cosmetic, so each has its own case here.
 */

describe('groupDigitsBD — Bangladeshi lakh/crore grouping (N-04)', () => {
  it('groups the last three digits, then twos', () => {
    // The rule that matters: 21,15,465 — NOT the Western 2,115,465. A
    // Bangladeshi reader parses lakh/crore without effort and has to
    // re-count Western grouping.
    expect(groupDigitsBD('2115465')).toBe('21,15,465');
    expect(groupDigitsBD('429000')).toBe('4,29,000');
    expect(groupDigitsBD('100000')).toBe('1,00,000');
    expect(groupDigitsBD('1500')).toBe('1,500');
  });

  it('leaves three digits or fewer ungrouped', () => {
    expect(groupDigitsBD('999')).toBe('999');
    expect(groupDigitsBD('0')).toBe('0');
  });

  it('handles a crore and beyond', () => {
    expect(groupDigitsBD('10000000')).toBe('1,00,00,000');
    expect(groupDigitsBD('123456789')).toBe('12,34,56,789');
  });

  it('never loses precision on a figure too large for a JS number', () => {
    // NUMERIC(18,2) can hold more paisa than 2^53. Formatting through
    // `Number` would silently alter the digits; walking the string cannot.
    const huge = '9007199254740993'; // 2^53 + 1
    expect(groupDigitsBD(huge).replace(/,/g, '')).toBe(huge);
  });
});

describe('formatMoney — negatives in parentheses (N-03)', () => {
  it('formats a positive amount with the symbol and BD grouping', () => {
    expect(formatMoney('100000.00')).toBe('৳ 1,00,000.00');
    expect(formatMoney('1500.00')).toBe('৳ 1,500.00');
    expect(formatMoney('0.00')).toBe('৳ 0.00');
    expect(formatMoney('999.99')).toBe('৳ 999.99');
  });

  it('parenthesises a negative rather than signing it', () => {
    // The convention every accountant reading this output expects, and the
    // one the source book uses on every statement it presents.
    expect(formatMoney('-1500.00')).toBe('(৳ 1,500.00)');
    expect(formatMoney('-429000.00')).toBe('(৳ 4,29,000.00)');
  });

  it('never emits a minus sign', () => {
    expect(formatMoney('-1.00')).not.toContain('-');
  });
});

describe('formatSignedMoney — the change-column exception (N-03a)', () => {
  it('signs both directions explicitly', () => {
    // A change column is the ONE place parentheses would mislead: they say
    // "this balance is negative", where the column means "this figure moved
    // down". Different facts, so a different convention.
    expect(formatSignedMoney('82500.00')).toBe('+৳ 82,500.00');
    expect(formatSignedMoney('-133933.00')).toBe('-৳ 1,33,933.00');
  });

  it('never parenthesises', () => {
    expect(formatSignedMoney('-1500.00')).not.toContain('(');
  });
});

describe('formatPercent / formatRatio — one decimal, and "not meaningful" (N-06, N-07)', () => {
  it('always renders one decimal, so a column of them stays aligned', () => {
    expect(formatPercent(32)).toBe('32.0%');
    expect(formatPercent('32.04')).toBe('32.0%');
    expect(formatPercent(0)).toBe('0.0%');
    expect(formatRatio(1.84)).toBe('1.8');
  });

  it('renders an uncomputable figure as "not meaningful", never as zero', () => {
    // FR-164 is explicit. A zero here is a number the user will act on; a
    // blank is a number they will assume is still loading.
    expect(formatPercent(null)).toBe(NOT_MEANINGFUL);
    expect(formatRatio(null)).toBe(NOT_MEANINGFUL);
    expect(formatRatio(Number.POSITIVE_INFINITY)).toBe(NOT_MEANINGFUL);
    expect(formatPercent(Number.NaN)).toBe(NOT_MEANINGFUL);
  });
});

describe('directionFromAmount', () => {
  it('classifies an already-signed amount for display only', () => {
    expect(directionFromAmount('100.00')).toBe('in');
    expect(directionFromAmount('-100.00')).toBe('out');
    expect(directionFromAmount('0.00')).toBe('neutral');
    expect(directionFromAmount(null)).toBe('neutral');
  });
});

describe('formatMoneyPlain — the symbol-free variant (N-05)', () => {
  it('drops the taka sign and changes nothing else', () => {
    // N-05: the symbol belongs on a figure in isolation and on a total, and
    // is omitted on the repeated rows of a column whose header carries it.
    // Twenty rows of ৳ down one column is twenty repetitions of a fact the
    // reader settled at the header, and it pushes the digits they are
    // actually scanning off their own alignment.
    expect(formatMoneyPlain('2115465.00')).toBe('21,15,465.00');
    expect(formatMoney('2115465.00')).toBe('৳ 21,15,465.00');
  });

  it('keeps N-04 grouping and N-03 parentheses exactly as formatMoney does', () => {
    // Dropping the symbol must change how much furniture surrounds the
    // number, never how the number itself reads.
    expect(formatMoneyPlain('-429000.00')).toBe('(4,29,000.00)');
    expect(formatMoneyPlain('-429000.00')).toBe(formatMoney('-429000.00').replace('৳ ', ''));
    expect(formatMoneyPlain('999.50')).toBe('999.50');
    expect(formatMoneyPlain('0.00')).toBe('0.00');
  });

  it('never loses precision on a figure too large for a JS number', () => {
    const huge = '9007199254740993.25';
    expect(formatMoneyPlain(huge)).toBe('9,00,71,99,25,47,40,993.25');
  });

  it('leaves every existing export signature alone', () => {
    // Other work depends on these; the new variant is additive.
    expect(formatMoney('100000.00')).toBe('৳ 1,00,000.00');
    expect(formatSignedMoney('-133933.00')).toBe('-৳ 1,33,933.00');
    expect(CURRENCY_SYMBOL).toBe('৳');
  });
});

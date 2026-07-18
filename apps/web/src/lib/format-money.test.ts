import { describe, expect, it } from 'vitest';
import { directionFromAmount, formatMoney, formatSignedMoney } from './format-money.js';

describe('formatMoney', () => {
  it('adds the Taka symbol and thousands separators', () => {
    expect(formatMoney('100000.00')).toBe('৳100,000.00');
    expect(formatMoney('1500.00')).toBe('৳1,500.00');
    expect(formatMoney('0.00')).toBe('৳0.00');
  });

  it('keeps the sign before the symbol for negative values', () => {
    expect(formatMoney('-1500.00')).toBe('-৳1,500.00');
  });

  it('handles values under 1000 without a stray separator', () => {
    expect(formatMoney('999.99')).toBe('৳999.99');
  });

  it('performs no rounding or arithmetic -- output digits match input exactly', () => {
    expect(formatMoney('1234567.89')).toBe('৳1,234,567.89');
  });
});

describe('formatSignedMoney', () => {
  it('prefixes a positive value with +', () => {
    expect(formatSignedMoney('80000.00')).toBe('+৳80,000.00');
  });

  it('leaves a negative value as-is (already has its own sign)', () => {
    expect(formatSignedMoney('-1500.00')).toBe('-৳1,500.00');
  });

  it('prefixes zero with + (not treated as negative)', () => {
    expect(formatSignedMoney('0.00')).toBe('+৳0.00');
  });
});

describe('directionFromAmount', () => {
  it('null is neutral', () => {
    expect(directionFromAmount(null)).toBe('neutral');
  });
  it('a negative amount is out', () => {
    expect(directionFromAmount('-1500.00')).toBe('out');
  });
  it('a positive amount is in', () => {
    expect(directionFromAmount('80000.00')).toBe('in');
  });
  it('exactly zero is neutral', () => {
    expect(directionFromAmount('0.00')).toBe('neutral');
  });
});

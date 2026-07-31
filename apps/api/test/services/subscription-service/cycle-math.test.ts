import { describe, expect, it } from 'vitest';
import { addCycle } from '../../../src/services/subscription-service/cycle-math.js';

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

describe('addCycle', () => {
  it('advances a monthly cycle by exactly one calendar month', () => {
    const result = addCycle(new Date('2026-03-15T00:00:00.000Z'), 'MONTHLY');
    expect(iso(result)).toBe('2026-04-15');
  });

  it('advances a quarterly cycle by exactly three calendar months', () => {
    const result = addCycle(new Date('2026-01-10T00:00:00.000Z'), 'QUARTERLY');
    expect(iso(result)).toBe('2026-04-10');
  });

  it('advances a yearly cycle by exactly twelve calendar months', () => {
    const result = addCycle(new Date('2026-06-01T00:00:00.000Z'), 'YEARLY');
    expect(iso(result)).toBe('2027-06-01');
  });

  it("clamps to the target month's own last day instead of rolling over (Jan 31 + 1 month = Feb 28)", () => {
    const result = addCycle(new Date('2026-01-31T00:00:00.000Z'), 'MONTHLY');
    expect(iso(result)).toBe('2026-02-28');
  });

  it('clamps correctly into a leap-year February (2028 is a leap year)', () => {
    const result = addCycle(new Date('2028-01-31T00:00:00.000Z'), 'MONTHLY');
    expect(iso(result)).toBe('2028-02-29');
  });

  it('clamps a quarterly cycle landing on a shorter month (May 31 + 3 months = Aug 31, but Jan 31 + 3 = Apr 30)', () => {
    const result = addCycle(new Date('2026-01-31T00:00:00.000Z'), 'QUARTERLY');
    expect(iso(result)).toBe('2026-04-30');
  });

  it('rolls over the calendar year when the target month index exceeds December', () => {
    const result = addCycle(new Date('2026-11-15T00:00:00.000Z'), 'QUARTERLY');
    expect(iso(result)).toBe('2027-02-15');
  });
});

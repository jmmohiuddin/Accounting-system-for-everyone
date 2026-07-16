import { describe, expect, it } from 'vitest';
import { summarize, type CheckResult } from '../../src/verification/types.js';

/**
 * DB-independent — summarize() is a pure function, so its aggregate-status
 * logic (PASS/WARNING/FAIL rollup) is tested here directly rather than by
 * manufacturing real database states, which is both simpler and runs
 * regardless of whether a live Postgres instance is available.
 */

function check(status: CheckResult['status'], id = 'x'): CheckResult {
  return { id, name: id, status, message: '', durationMs: 1 };
}

describe('summarize()', () => {
  it('is PASS when every check passes', () => {
    const report = summarize([check('PASS', 'a'), check('PASS', 'b')], 10);
    expect(report.summary).toEqual({ pass: 2, fail: 0, warning: 0, overallStatus: 'PASS' });
  });

  it('is WARNING when nothing fails but at least one check warns', () => {
    const report = summarize([check('PASS', 'a'), check('WARNING', 'b')], 10);
    expect(report.summary).toEqual({ pass: 1, fail: 0, warning: 1, overallStatus: 'WARNING' });
  });

  it('is FAIL when any check fails, even alongside warnings', () => {
    const report = summarize([check('PASS', 'a'), check('WARNING', 'b'), check('FAIL', 'c')], 10);
    expect(report.summary).toEqual({ pass: 1, fail: 1, warning: 1, overallStatus: 'FAIL' });
  });

  it('is PASS for an empty check list (vacuously nothing failed or warned)', () => {
    const report = summarize([], 0);
    expect(report.summary).toEqual({ pass: 0, fail: 0, warning: 0, overallStatus: 'PASS' });
  });

  it('carries totalDurationMs and a generatedAt timestamp through unchanged', () => {
    const report = summarize([check('PASS')], 42);
    expect(report.totalDurationMs).toBe(42);
    expect(() => new Date(report.generatedAt).toISOString()).not.toThrow();
  });
});

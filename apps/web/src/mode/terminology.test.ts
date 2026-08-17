import { describe, expect, it } from 'vitest';
import { TERM_KEYS, term, termEntry, termInfo } from './terminology.js';
import { containsTier1Term, findTier1Terms } from './tier1-terms.js';

describe('terminology dictionary (§13.2)', () => {
  it('gives every concept both a Simple and an Accounting wording — M-03, one figure, two labels', () => {
    for (const key of TERM_KEYS) {
      const entry = termEntry(key);
      expect(entry.simple.length, `${key}.simple`).toBeGreaterThan(0);
      expect(entry.accounting.length, `${key}.accounting`).toBeGreaterThan(0);
    }
  });

  it('V-01: no Simple-mode wording in the dictionary contains a Tier 1 term', () => {
    const offenders = TERM_KEYS.filter((key) => containsTier1Term(termEntry(key).simple)).map(
      (key) => `${key}: "${termEntry(key).simple}" (${findTier1Terms(termEntry(key).simple)})`,
    );
    expect(offenders).toEqual([]);
  });

  it('never says what §13.2 says never to say — in either column', () => {
    for (const key of TERM_KEYS) {
      const entry = termEntry(key);
      for (const banned of entry.never ?? []) {
        const pattern = new RegExp(`\\b${banned}\\b`, 'i');
        expect(pattern.test(entry.simple), `${key}.simple says "${banned}"`).toBe(false);
        expect(pattern.test(entry.accounting), `${key}.accounting says "${banned}"`).toBe(false);
      }
    }
  });

  it('uses one spelling of aging, everywhere (§13.2)', () => {
    for (const key of TERM_KEYS) {
      const entry = termEntry(key);
      expect(`${entry.simple} ${entry.accounting}`).not.toMatch(/\bageing\b/i);
    }
  });

  it('term() returns the wording for the mode it is asked about', () => {
    expect(term('grossProfit', 'SIMPLE')).toBe('Left after cost');
    expect(term('grossProfit', 'ACCOUNTING')).toBe('Gross profit');
    expect(term('trialBalance', 'SIMPLE')).toBe('Check everything adds up');
    expect(term('trialBalance', 'ACCOUNTING')).toBe('Trial Balance');
  });

  it('V-02: termInfo() hands the learning layer the Accounting term while the user is in Simple mode', () => {
    const info = termInfo('recordedEntry', 'SIMPLE');
    expect(info.text).toBe('What we recorded');
    expect(info.accounting).toBe('Journal entry');
    expect(info.key).toBe('recordedEntry');
  });
});

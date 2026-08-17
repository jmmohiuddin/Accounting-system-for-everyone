import type { Asset } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { explainTerm } from '../../../src/services/depreciation-service/term-explanation.js';

/**
 * TR-DEP-02 / FR-121 — "Amortization over the SHORTER of the two lives,
 * straight-line, **with the system stating which life governs and why**."
 *
 * The second half of that sentence is a requirement about EXPLAINING a
 * figure, not about computing one, and it is the half that is easy to ship
 * without noticing it is missing. `resolveTerm` already returns the shorter
 * life; a build that stopped there would satisfy every arithmetic test in
 * `schedule.test.ts` and fail FR-121 completely.
 *
 * So this suite asserts the SENTENCE, and asserts that it names both lives
 * — because "amortized over 60 months" tells a founder nothing about
 * whether somebody typed the licence term wrong.
 */

type TermInput = Pick<
  Asset,
  'usefulLifeMonths' | 'legalLifeMonths' | 'assetClass' | 'depreciationMethod'
>;

function tangible(overrides: Partial<TermInput> = {}): TermInput {
  return {
    assetClass: 'TANGIBLE',
    usefulLifeMonths: 60,
    legalLifeMonths: null,
    depreciationMethod: 'STRAIGHT_LINE',
    ...overrides,
  };
}

function intangible(overrides: Partial<TermInput> = {}): TermInput {
  return { ...tangible(overrides), assetClass: 'INTANGIBLE', ...overrides };
}

describe('explainTerm', () => {
  it('a tangible asset is DEPRECIATED over its useful life, and says only that', () => {
    const term = explainTerm(tangible({ usefulLifeMonths: 60 }));

    expect(term.months).toBe(60);
    expect(term.governedBy).toBe('USEFUL');
    expect(term.explanation).toBe(
      'Depreciated over 60 months (5 years), its expected useful life.',
    );
  });

  it('an intangible is AMORTIZED, not depreciated — the word is the requirement', () => {
    const term = explainTerm(intangible({ usefulLifeMonths: 36, legalLifeMonths: null }));

    expect(term.explanation.startsWith('Amortized')).toBe(true);
  });

  it('when the LEGAL life is shorter it governs, and the sentence says why', () => {
    const term = explainTerm(intangible({ usefulLifeMonths: 240, legalLifeMonths: 120 }));

    expect(term.months).toBe(120);
    expect(term.governedBy).toBe('LEGAL');
    // Both lives appear, so a founder can see that the 240 they typed is
    // being overridden by the 120 — which is the whole point of FR-121.
    expect(term.explanation).toContain('120 months (10 years)');
    expect(term.explanation).toContain('240 months (20 years)');
    expect(term.explanation).toContain('LEGAL life');
    expect(term.explanation).toContain(
      'you cannot write an asset off over a period during which you have no right to use it',
    );
  });

  it('when the USEFUL life is shorter it governs, and the sentence says why', () => {
    const term = explainTerm(intangible({ usefulLifeMonths: 36, legalLifeMonths: 240 }));

    expect(term.months).toBe(36);
    expect(term.governedBy).toBe('USEFUL');
    expect(term.explanation).toContain('USEFUL life');
    expect(term.explanation).toContain('240 months (20 years)');
    expect(term.explanation).toContain('earning nothing');
  });

  it('equal lives say neither governs, rather than naming one arbitrarily', () => {
    const term = explainTerm(intangible({ usefulLifeMonths: 120, legalLifeMonths: 120 }));

    expect(term.governedBy).toBe('EQUAL');
    expect(term.explanation).toContain('neither one governs over the other');
  });

  it('an intangible with no legal life reads like a tangible one', () => {
    // A trademark that can be renewed indefinitely has no expiring legal
    // life, and "USEFUL" here means "there was no comparison to make", not
    // "legal lost the comparison".
    const term = explainTerm(intangible({ usefulLifeMonths: 120, legalLifeMonths: null }));

    expect(term.governedBy).toBe('USEFUL');
    expect(term.explanation).toBe(
      'Amortized over 120 months (10 years), its expected useful life.',
    );
  });

  it('NONE says the asset does not depreciate at all', () => {
    const term = explainTerm(tangible({ depreciationMethod: 'NONE' }));

    expect(term.explanation).toBe(
      'This asset does not depreciate. No schedule is generated and nothing will ever post against it.',
    );
  });

  it('never prints a fractional year', () => {
    // 38 months rendered as "3.2 years" invites a reader to multiply 3.2 by
    // 12 and get 38.4. A term that does not divide evenly is stated in
    // months alone.
    const term = explainTerm(tangible({ usefulLifeMonths: 38 }));

    expect(term.explanation).toContain('38 months');
    expect(term.explanation).not.toContain('year');
  });

  it('reports both raw lives alongside the resolved one, so a caller need not re-derive them', () => {
    const term = explainTerm(intangible({ usefulLifeMonths: 240, legalLifeMonths: 120 }));

    expect(term.usefulLifeMonths).toBe(240);
    expect(term.legalLifeMonths).toBe(120);
    expect(term.months).toBe(120);
  });
});

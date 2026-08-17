import { describe, expect, it } from 'vitest';
import { TERM_KEYS, findTier1Terms } from '@/mode';
import { FIRST_RUN_NOTES } from './first-run-content.js';
import {
  GLOSSARY,
  GLOSSARY_CATEGORIES,
  glossaryEntry,
  searchGlossary,
} from './glossary-content.js';
import { REPORT_GUIDANCE } from './report-guidance.js';

/**
 * The learning layer's copy is the one part of it that cannot be checked by
 * reading the code, so it is checked here instead.
 *
 * **V-01** is the rule this file exists for. Document 8 says it is "the most
 * frequently violated rule in products of this kind, and the violations are
 * almost always in error text and navigation, because both are written last
 * and reviewed least" — explanatory copy is written in exactly the same
 * conditions. A human reviewer reading forty entries will not catch the one
 * that says "when you post this". The regex will.
 *
 * The one exemption is `accountingTerm`, and it is the point of V-02: the
 * glossary must be allowed to *name* "Trial balance" as the thing it is
 * defining, while never using the words casually in the explanation beside
 * it. `aliases` is exempt too — it is search input and is never rendered.
 */

/** Every string a reader can actually see, per entry. */
function readerFacingStrings(): { where: string; text: string }[] {
  const strings: { where: string; text: string }[] = [];
  for (const entry of GLOSSARY) {
    strings.push({ where: `glossary ${entry.key} simpleTerm`, text: entry.simpleTerm });
    strings.push({ where: `glossary ${entry.key} explanation`, text: entry.explanation });
  }
  for (const note of FIRST_RUN_NOTES) {
    strings.push({ where: `first-run ${note.key} title`, text: note.title });
    strings.push({ where: `first-run ${note.key} body`, text: note.body });
  }
  for (const guidance of REPORT_GUIDANCE) {
    strings.push({ where: `guidance ${guidance.key} name`, text: guidance.reportName });
    guidance.points.forEach((point, index) => {
      strings.push({ where: `guidance ${guidance.key} point ${index}`, text: point });
    });
  }
  return strings;
}

describe('learning-layer copy', () => {
  it('uses no Tier 1 vocabulary anywhere a reader can see it (V-01)', () => {
    const violations = readerFacingStrings()
      .map(({ where, text }) => ({ where, terms: findTier1Terms(text) }))
      .filter(({ terms }) => terms.length > 0);

    expect(violations).toEqual([]);
  });

  it('still names the accounting term for every concept (V-02)', () => {
    for (const entry of GLOSSARY) {
      expect(entry.accountingTerm.length).toBeGreaterThan(0);
      expect(entry.accountingTerm).not.toBe(entry.simpleTerm);
    }
  });

  it('resolves every concept the mode dictionary can ask for', () => {
    // ── This is NOT the FR-181 coverage test, though it used to claim to
    // be ─────────────────────────────────────────────────────────────────
    //
    // It was named "explains every concept in the §13.2 dictionary
    // (FR-181)" and it passed on every run while the glossary explained 43
    // of Document 1's 200 concepts. It could not have failed: the glossary
    // was written from `TERM_KEYS`, so the yardstick and the thing being
    // measured were the same object.
    //
    // The job it does have is real and worth keeping. Every `<Term>`
    // tooltip resolves its wording through `glossaryEntry(key)`, so a
    // `TermKey` with no entry renders the raw key to a reader. That is
    // what this guards.
    //
    // Coverage against Document 1 lives in `syllabus-coverage.test.ts`,
    // which grades against a transcription of the document and checks that
    // transcription against the document itself.
    const missing = TERM_KEYS.filter((key) => glossaryEntry(key) === undefined);

    expect(missing).toEqual([]);
  });

  it('gives every term exactly the two sentences §14 asks for', () => {
    const wrong = GLOSSARY.filter(
      (entry) => entry.explanation.trim().split(/(?<=\.)\s+/).length !== 2,
    ).map((entry) => entry.key);

    expect(wrong).toEqual([]);
  });

  it('never raises its voice — §13.1 forbids exclamation marks', () => {
    const shouting = readerFacingStrings().filter(({ text }) => text.includes('!'));

    expect(shouting).toEqual([]);
  });

  it('does not talk down: no "simply", no "just", no congratulation (§13.1)', () => {
    const patronising = readerFacingStrings().filter(({ text }) =>
      /\b(simply|just remember|well done|congratulations|great job|nice work)\b/i.test(text),
    );

    expect(patronising).toEqual([]);
  });

  it('keeps every key unique and every category real', () => {
    const keys = GLOSSARY.map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);

    for (const entry of GLOSSARY) {
      expect(GLOSSARY_CATEGORIES).toContain(entry.category);
    }
  });

  it('points every first-run explanation at a concept that exists', () => {
    for (const note of FIRST_RUN_NOTES) {
      expect(glossaryEntry(note.concept), note.key).toBeDefined();
    }
  });

  it('covers the three concepts FR-183 names by name', () => {
    const concepts = FIRST_RUN_NOTES.map((note) => note.concept);

    // A first credit sale, an advance received, an equipment purchase.
    expect(concepts).toContain('accountsReceivable');
    expect(concepts).toContain('deferredRevenue');
    expect(concepts).toContain('depreciation');
  });
});

describe('searchGlossary', () => {
  it('finds a concept by the plain wording', () => {
    expect(searchGlossary('owed to you').map((entry) => entry.key)).toContain('accountsReceivable');
  });

  it('finds a concept by the accounting wording', () => {
    expect(searchGlossary('accounts receivable').map((entry) => entry.key)).toContain(
      'accountsReceivable',
    );
  });

  it('finds a concept by a word the product itself never says', () => {
    // Someone taught "debtors" thirty years ago must still land somewhere.
    expect(searchGlossary('debtors').map((entry) => entry.key)).toContain('accountsReceivable');
  });

  it('returns everything for an empty search rather than nothing', () => {
    expect(searchGlossary('  ')).toHaveLength(GLOSSARY.length);
  });

  it('returns nothing for a word that is genuinely absent', () => {
    expect(searchGlossary('xylophone')).toEqual([]);
  });
});

describe('report guidance', () => {
  it('states an action or a condition, never a definition (FR-185)', () => {
    // A definition opens by naming the thing and saying what it "is" or
    // "measures". Guidance opens with a condition to check or an instruction
    // to follow. This catches the drift back into dictionary voice.
    const definitions = REPORT_GUIDANCE.flatMap((guidance) =>
      guidance.points
        .filter((point) =>
          /^(the|a|an)\b[^.]*\b(is|are|means|measures|shows the ratio)\b/i.test(point),
        )
        .map((point) => `${guidance.key}: ${point}`),
    );

    expect(definitions).toEqual([]);
  });

  it('gives every report at least two things to do', () => {
    for (const guidance of REPORT_GUIDANCE) {
      expect(guidance.points.length, guidance.key).toBeGreaterThanOrEqual(2);
    }
  });
});

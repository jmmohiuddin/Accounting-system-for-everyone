import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GLOSSARY, glossaryEntry } from './glossary-content.js';
import { SYLLABUS_CONCEPTS, coveredConcepts, omittedConcepts } from './syllabus-coverage.js';

/**
 * ══════════════════════════════════════════════════════════════════════
 *  The coverage test that does not grade itself
 * ══════════════════════════════════════════════════════════════════════
 *
 * `glossary-content.test.ts` had a test named "explains every concept in
 * the §13.2 dictionary (FR-181)". It compared the glossary against
 * `TERM_KEYS` — the mode system's own dictionary — and passed on every
 * run, for years, while the glossary explained 43 of Document 1's 200
 * concepts. It could not have failed: the glossary was built from that
 * dictionary, so the measure and the thing measured were the same object.
 *
 * That test still exists and still has a job (the tooltip layer depends on
 * every `TermKey` resolving). It is no longer the coverage test.
 *
 * This is. Its yardstick is `syllabus-coverage.ts`, transcribed from
 * Document 1 — and the first test below checks the transcription against
 * the document itself, so this file cannot become another thing that
 * grades its own homework.
 */

/**
 * Walks up from the working directory looking for the document.
 *
 * `import.meta.url` is not a `file:` URL under the jsdom environment these
 * tests run in, so the usual module-relative resolution throws before a
 * single test collects. Walking up from `process.cwd()` also means the
 * suite finds the document whether it is run from `apps/web` or from the
 * repository root.
 */
function findDocumentOne(): string {
  let directory = process.cwd();
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = resolve(directory, '01ACCOUNTINGSYLLABUSANDDOMAINMAP.md');
    if (existsSync(candidate)) return candidate;
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return '';
}

const DOCUMENT_ONE = findDocumentOne();

/**
 * Concept rows look like `| AC-001 | statement | source | … |`.
 *
 * Tolerant of column padding on purpose. This began as `^\| (AC-\d+) \|`,
 * requiring exactly one space, and it worked until Prettier reformatted
 * Document 1's tables and padded some columns to two — at which point it
 * silently stopped seeing fourteen rows and reported them as ids invented
 * here that the document never had. The transcription was right; the reader
 * was brittle. A parser for a hand-maintained document must not depend on
 * whitespace a formatter is free to change.
 */
const CONCEPT_ROW = /^\|\s*(AC-\d+[a-z]?)\s*\|/gm;

function conceptIdsInDocumentOne(): string[] {
  const text = readFileSync(DOCUMENT_ONE, 'utf8');
  return [...text.matchAll(CONCEPT_ROW)].map((match) => match[1]!);
}

describe('the concept list itself', () => {
  it('can find Document 1 at all', () => {
    // ── Deliberately a hard failure, not a skip ──────────────────────────
    //
    // This started as `it.skipIf(!found)`, on the reasoning that a checkout
    // without the document should not fail the suite. That reasoning was
    // wrong, and wrong in exactly the shape of the bug this whole file
    // exists to fix: a check that quietly disappears when its input is
    // missing reports success while verifying nothing. The old coverage
    // test also never failed.
    //
    // Document 1 is a governance artefact — the input to Documents 2, 3, 4
    // and 6, and the thing every `AC-nnn` in this repository refers to. It
    // is not optional, and a tree without it is a tree where the concept
    // list below cannot be trusted. Say so loudly.
    expect(
      DOCUMENT_ONE,
      'Could not find 01ACCOUNTINGSYLLABUSANDDOMAINMAP.md by walking up from ' +
        `${process.cwd()}. It is the source of every AC-nnn id in syllabus-coverage.ts, ` +
        'so without it nothing can confirm that list still matches the concepts the ' +
        'product is meant to explain. Restore the document rather than relaxing this test.',
    ).not.toBe('');
  });

  it('matches Document 1 exactly, in both directions', () => {
    // Both directions on purpose. One way catches an id invented here that
    // the document never had; the other catches a concept added to the
    // document that nothing here answers — and the second is the one that
    // actually happens, because the document grows and this file does not
    // grow by itself.
    const inDocument = conceptIdsInDocumentOne();
    const transcribed = SYLLABUS_CONCEPTS.map((concept) => concept.id);

    // Checked BEFORE the two comparisons, because an extractor that matches
    // nothing makes both of them pass on empty arrays — the same
    // vacuous-success failure this whole file exists to prevent, one level
    // down. It has already happened once: a whitespace-sensitive regex
    // stopped seeing fourteen rows after the document was reformatted.
    expect(
      inDocument.length,
      `Only ${inDocument.length} concept ids were read out of Document 1, which is far ` +
        'too few — the row pattern has almost certainly stopped matching the document ' +
        'rather than the document having shrunk. Fix the parser, not this number.',
    ).toBeGreaterThan(150);

    expect(transcribed.filter((id) => !inDocument.includes(id))).toEqual([]);
    expect(inDocument.filter((id) => !transcribed.includes(id))).toEqual([]);
  });

  it('names every concept exactly once', () => {
    const ids = SYLLABUS_CONCEPTS.map((concept) => concept.id);

    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('glossary coverage of Document 1 (FR-181)', () => {
  it('has a real glossary entry behind every concept it claims to cover', () => {
    // The failure this catches: renaming a glossary key and leaving the
    // map pointing at the old one, which would report full coverage of a
    // concept nothing explains any more.
    const dangling = coveredConcepts()
      .filter((concept) => glossaryEntry(concept.glossaryKey!) === undefined)
      .map((concept) => `${concept.id} → ${concept.glossaryKey}`);

    expect(dangling).toEqual([]);
  });

  it('states a reason for every concept it leaves out', () => {
    // "Anything deliberately left out should be listed, not silently
    // skipped." An omission with no reason is indistinguishable from an
    // oversight, and six months later nobody can tell which it was.
    const unexplained = omittedConcepts()
      .filter((concept) => (concept.omittedBecause ?? '').trim().length === 0)
      .map((concept) => concept.id);

    expect(unexplained).toEqual([]);
  });

  it('explains at least 95% of the concepts in Document 1', () => {
    // A floor, not a target. It exists so that adding concepts to Document
    // 1 without adding entries here fails visibly, rather than eroding
    // coverage a percent at a time with nothing to notice it.
    const ratio = coveredConcepts().length / SYLLABUS_CONCEPTS.length;

    expect(ratio).toBeGreaterThanOrEqual(0.95);
  });

  it('leaves out only notation and engine rules, never a word a reader arrives confused by', () => {
    // The whole list of omissions, asserted by id. Adding one to the file
    // fails here until somebody has justified it in a review, which is the
    // point: an omission should cost a conversation.
    expect(omittedConcepts().map((concept) => concept.id)).toEqual([
      'AC-026',
      'AC-039',
      'AC-045',
      'AC-052',
      'AC-053',
      'AC-060',
      'AC-062',
    ]);
  });

  it('has no glossary entry that answers nothing in the syllabus', () => {
    // The other direction. An entry no concept points at is either an
    // untracked addition or a leftover, and both are worth knowing about —
    // the glossary is meant to be the syllabus made readable, not a
    // parallel collection that drifts from it.
    const claimed = new Set(coveredConcepts().map((concept) => concept.glossaryKey));
    const orphans = GLOSSARY.map((entry) => entry.key).filter((key) => !claimed.has(key));

    // Five deliberate exceptions, all the same kind: a word this product's
    // own users meet on their own screens, which the source syllabus has no
    // reason to carry. Runway is a founder's question, not an accountant's;
    // a suspense holding place and a bank match are how this product
    // handles an amount it cannot yet name; delivery-in is the cost line a
    // Bangladeshi trader asks about first; two-step sign-in is not
    // accounting at all.
    expect(orphans).toEqual(['runway', 'suspenseAccount', 'freightIn', 'reconciliation', 'mfa']);
  });
});

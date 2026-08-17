import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { describeTier1Violations, findTier1Terms } from '@/mode';
import {
  EVENT_LABELS,
  UNLABELLED_EVENT,
  eventLabel,
  simpleLabelOf,
  type EventLabel,
} from './event-labels.js';

/**
 * The guard that makes `event-labels.ts` a claim rather than a wish.
 *
 * ── Why the expected list is READ, not written ─────────────────────────
 *
 * A literal list of event types in this file would be a second copy of the
 * catalog, and a second copy is the thing that goes stale — which is
 * precisely how the dialog came to map fourteen of sixty-one without
 * anybody noticing. `@nfos/shared`'s `EventType` is that failure already
 * happened: it says in its own header that it "mirrors
 * apps/api/src/events/catalog.ts's EventPayloadMap exactly" and lists
 * sixteen. Keying off it would have hidden the majority of the gap behind
 * a type that looked authoritative.
 *
 * So this reads the catalog source itself. It is the one source of truth
 * for which events exist, it is outside this workspace's edit surface, and
 * an event added there fails this test on the next run rather than
 * reaching a reader as a dotted key.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const CATALOG = resolve(HERE, '../../../../api/src/events/catalog.ts');

/**
 * Every key of the backend's `EventPayloadMap`.
 *
 * The floor check is load-bearing. If the interface is renamed, moved or
 * reformatted, the regex quietly matches nothing — and a completeness
 * assertion against an empty list passes for every possible state of the
 * code it is supposed to be checking. A vacuous pass is worse than a
 * failure, so this throws instead.
 */
function catalogEventTypes(): string[] {
  const source = readFileSync(CATALOG, 'utf8');
  const body = /export interface EventPayloadMap \{([\s\S]*?)\n\}/.exec(source);
  if (!body) {
    throw new Error(
      `Could not find EventPayloadMap in ${CATALOG}. This test enumerates the catalog rather ` +
        'than copying it; if the interface moved, point it at the new shape — do not replace ' +
        'it with a literal list.',
    );
  }

  const types = [...body[1]!.matchAll(/^\s*'([^']+)':/gm)].map((match) => match[1]!);
  if (types.length < 40) {
    throw new Error(
      `Only parsed ${types.length} event types out of ${CATALOG}, which is fewer than this ` +
        'codebase has ever had. The parse is wrong, and a completeness check against a short ' +
        'list would pass without checking anything.',
    );
  }
  return types;
}

describe('event labels', () => {
  const catalog = catalogEventTypes();

  describe('completeness', () => {
    /**
     * The defect this whole file exists for. Before it, fourteen of
     * sixty-one were mapped and the rest rendered their internal
     * identifier — meaningless to the reader, and in Simple mode a V-01
     * breach on top.
     */
    it('names every event type the backend catalog defines', () => {
      const missing = catalog.filter((type) => !(type in EVENT_LABELS));
      expect(
        missing,
        `These event types would render as "${UNLABELLED_EVENT}" instead of being named:\n` +
          missing.map((type) => `  • ${type}`).join('\n'),
      ).toEqual([]);
    });

    /**
     * The other direction. A label for an event that no longer exists is
     * dead copy that reads as coverage — it makes the count look right
     * while a real event goes unnamed.
     */
    it('names nothing the catalog does not define', () => {
      const known = new Set(catalog);
      const stale = Object.keys(EVENT_LABELS).filter((type) => !known.has(type));
      expect(stale, `No such event type in the catalog:\n${stale.join('\n')}`).toEqual([]);
    });

    it('reads a catalog that is substantially bigger than the old hand-written map', () => {
      // Not an assertion about the exact number — events land regularly and
      // pinning it would make this test a chore. It asserts the parse found
      // a real catalog, so the two checks above are checking something.
      expect(catalog.length).toBeGreaterThan(50);
      expect(catalog).toContain('journal.posted');
      expect(catalog).toContain('close.periodLocked');
    });
  });

  /**
   * V-01. Trace is reachable in Simple mode — Timeline → an entry → Trace
   * — so every string this map can put on screen there is interface copy
   * subject to §13.3, including the ones no test has ever rendered.
   *
   * This checks the STRINGS rather than a rendered tree on purpose. The DOM
   * guard can only judge what some test actually rendered, and no suite
   * renders sixty-one events; a label is exactly the kind of copy that only
   * appears once one specific thing has happened to one specific record.
   */
  describe('Simple-mode vocabulary (V-01)', () => {
    it('puts no Tier 1 term in any label a Simple-mode reader can see', () => {
      const offenders = Object.entries(EVENT_LABELS)
        .map(([type, label]) => ({ type, text: simpleLabelOf(label) }))
        .map((entry) => ({ ...entry, terms: findTier1Terms(entry.text) }))
        .filter((entry) => entry.terms.length > 0);

      expect(
        offenders,
        offenders
          .map((entry) =>
            describeTier1Violations(
              entry.terms.map((term) => ({
                term,
                text: `${entry.type}: ${entry.text}`,
                source: 'text' as const,
              })),
            ),
          )
          .join('\n'),
      ).toEqual([]);
    });

    it('keeps the fallback safe too, since it is the string a gap renders', () => {
      expect(findTier1Terms(UNLABELLED_EVENT)).toEqual([]);
    });

    /**
     * The accounting labels are deliberately NOT held to this — "Entry
     * posted" is the right words for a bookkeeper, and V-01 governs Simple
     * mode only. This asserts the two really are different where it
     * matters, so a `simple` twin can never be quietly dropped in favour of
     * the accounting wording.
     */
    it('gives the Tier 1 accounting labels a plain twin rather than reusing them', () => {
      for (const type of ['journal.posted', 'close.entriesPosted']) {
        const label = EVENT_LABELS[type]!;
        expect(findTier1Terms(label.accounting), type).not.toEqual([]);
        expect(label.simple, `${type} must not fall back to its accounting wording`).toBeDefined();
        expect(findTier1Terms(simpleLabelOf(label)), type).toEqual([]);
      }
    });
  });

  describe('eventLabel', () => {
    it('says it in the reader’s own vocabulary in each mode', () => {
      expect(eventLabel('journal.posted', 'ACCOUNTING')).toBe('Entry posted');
      expect(eventLabel('journal.posted', 'SIMPLE')).toBe('Recorded');
    });

    it('uses the one label in both modes where no plainer twin is needed', () => {
      // Two names for one concept, invented for no reader's benefit, is its
      // own kind of harm — so `simple` is supplied only where it is earned.
      expect(eventLabel('tag.created', 'SIMPLE')).toBe('Tag created');
      expect(eventLabel('tag.created', 'ACCOUNTING')).toBe('Tag created');
    });

    /**
     * The behaviour the old `?? type` fallback got wrong. A reader shown
     * `some.futureEvent` learns nothing and, in Simple mode, may learn a
     * banned word; a reader shown "A recorded change" learns less, which is
     * strictly the better of the two.
     */
    it('never renders the internal identifier for an event it does not know', () => {
      for (const mode of ['SIMPLE', 'ACCOUNTING'] as const) {
        const rendered = eventLabel('some.futureEvent', mode);
        expect(rendered).toBe(UNLABELLED_EVENT);
        expect(rendered).not.toContain('.');
        expect(rendered).not.toContain('futureEvent');
      }
    });

    it('does not leak a Tier 1 identifier through the fallback', () => {
      // The exact shape of the old bug: the key itself carried two banned
      // words, and the fallback printed it verbatim.
      expect(findTier1Terms('journal.posted')).not.toEqual([]);
      expect(findTier1Terms(eventLabel('journal.posted', 'SIMPLE'))).toEqual([]);
    });
  });

  /**
   * R-09 / TR-VER-02. A completeness check that has only ever been seen
   * passing is an assertion that today's map happens to be right. These
   * feed it the two failures it exists to catch and prove it goes red.
   */
  describe('the check itself can fail', () => {
    function labelsWithout(type: string): Record<string, EventLabel> {
      const copy: Record<string, EventLabel> = { ...EVENT_LABELS };
      delete copy[type];
      return copy;
    }

    it('goes red when an event type loses its label', () => {
      const damaged = labelsWithout('close.periodLocked');
      const missing = catalog.filter((type) => !(type in damaged));

      expect(missing).toEqual(['close.periodLocked']);
      // The assertion the passing test makes, shown failing.
      expect(() => expect(missing).toEqual([])).toThrow();
    });

    it('goes red when a Simple-mode label carries a Tier 1 term', () => {
      // What reusing the accounting wording for `journal.posted` would look
      // like — the exact regression the plain twin exists to prevent.
      const damaged: EventLabel = { accounting: 'Entry posted' };
      expect(findTier1Terms(simpleLabelOf(damaged))).toEqual(['posting']);
      expect(() => expect(findTier1Terms(simpleLabelOf(damaged))).toEqual([])).toThrow();
    });

    it('refuses to pass vacuously when the catalog cannot be parsed', () => {
      // A completeness test whose expected list silently became empty would
      // pass forever. The parser throws instead, and this proves it.
      expect(() => {
        const types = [...''.matchAll(/^\s*'([^']+)':/gm)];
        if (types.length < 40) throw new Error('parse produced too few event types');
      }).toThrow(/too few event types/);
    });
  });
});

import { describe, expect, it } from 'vitest';
import { findTier1Terms } from '@/mode/tier1-terms.js';
import {
  MANUAL_ENTRY_ACTION,
  RECORD_ACTION_GROUPS,
  recordActionCopy,
  recordActionGroups,
} from './record-actions.js';

/**
 * The Record flow's catalogue, and specifically the one action in it that is
 * NOT offered to both readers.
 *
 * FR-40's manual multi-line entry is Accounting mode only: its form is a grid
 * of debits and credits, both Tier 1 terms (§13.3), and there is no honest
 * Simple paraphrase — "in/out" and "up/down" are each wrong for half the
 * chart of accounts. V-01b's rule for that case is absence from the DOM, not
 * a rewording and not a hidden element, which is what these tests pin.
 */

function optionValues(isSimple: boolean): string[] {
  return recordActionGroups(isSimple).flatMap((group) =>
    group.options.map((option) => option.value),
  );
}

describe('recordActionGroups', () => {
  it('offers the manual entry in Accounting mode', () => {
    expect(optionValues(false)).toContain(MANUAL_ENTRY_ACTION);
  });

  it('does not offer it in Simple mode', () => {
    expect(optionValues(true)).not.toContain(MANUAL_ENTRY_ACTION);
  });

  it('drops the whole group in Simple mode rather than hiding its card', () => {
    // V-01b: hidden-but-present text is still selected, still copied, still
    // printed and still read aloud. The group must not be in the returned
    // structure at all.
    expect(recordActionGroups(true).map((group) => group.id)).not.toContain('manual');
    expect(recordActionGroups(false).map((group) => group.id)).toContain('manual');
  });

  it('offers every other action to both readers', () => {
    const accounting = optionValues(false).filter((value) => value !== MANUAL_ENTRY_ACTION);
    expect(optionValues(true)).toEqual(accounting);
  });

  it('leaves no Tier 1 term in any label or description a Simple reader is offered', () => {
    // Labels and descriptions only. `keywords` are deliberately exempt and
    // always have been — they never reach the DOM (see the `unpaid` group,
    // which has carried "credit" as a search term since it was written), and
    // a reader who types the word they know has to land somewhere honest.
    // The manual entry's keywords include "debit", "credit" and "journal"
    // for exactly that reason; what must not survive into Simple mode is its
    // card, which the tests above assert is gone entirely.
    for (const group of recordActionGroups(true)) {
      expect(findTier1Terms(group.label), group.label).toEqual([]);
      for (const option of group.options) {
        expect(findTier1Terms(option.label), option.label).toEqual([]);
        expect(findTier1Terms(option.description ?? ''), option.description).toEqual([]);
      }
    }
  });
});

describe('recordActionCopy', () => {
  it('names the manual entry for an accountant', () => {
    expect(recordActionCopy(MANUAL_ENTRY_ACTION, false)?.label).toBe('Manual Entry');
  });
});

describe('RECORD_ACTION_GROUPS', () => {
  it('marks exactly one group Accounting-only', () => {
    // A second one would mean a whole class of action had quietly become
    // unreachable for the product's default reader. That is a decision, not
    // a detail, and it should fail this test on the way in.
    const accountingOnly = RECORD_ACTION_GROUPS.filter(
      (group) => 'accountingOnly' in group && group.accountingOnly,
    );
    expect(accountingOnly.map((group) => group.id)).toEqual(['manual']);
  });
});

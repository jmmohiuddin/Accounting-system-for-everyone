import { describe, expect, it } from 'vitest';
import {
  TIER_1_TERMS,
  containsTier1Term,
  describeTier1Violations,
  findTier1Terms,
  findTier1Violations,
} from './tier1-terms.js';

function html(markup: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = markup;
  return host;
}

describe('Tier 1 term matching (§13.3)', () => {
  it('lists the fourteen terms the specification names', () => {
    expect(TIER_1_TERMS).toHaveLength(14);
  });

  it.each([
    ['We debited your cash account', 'debit'],
    ['Credits must equal debits', 'credit'],
    ['Posts a real journal entry immediately', 'journal'],
    ['Every event on the ledger', 'ledger'],
    ['Open the general ledger', 'ledger'],
    ['Trial Balance', 'trial balance'],
    ['Enter the account code', 'account code or number'],
    ['Find it by account number', 'account code or number'],
    ['Posting failed', 'posting'],
    ['A subscription posts to the ledger', 'posting'],
    ['Shown as a T-account', 'T-account'],
    ['Its normal balance is a debit', 'normal balance'],
    ['A contra-asset account', 'contra'],
    ['On an accrual basis', 'accrual'],
    ['Double-entry bookkeeping', 'double-entry'],
  ])('flags %j', (text, expected) => {
    expect(findTier1Terms(text)).toContain(expected);
  });

  it.each([
    // Word boundaries: these are different words, not the banned ones.
    'Creditors are people you owe',
    'Sign the contract',
    'Your postal address',
    'A discount of 10%',
    'Accounts you can pay from',
    'Balance at the end of the month',
    'Your account is in good standing',
  ])('does not flag %j', (text) => {
    expect(containsTier1Term(text)).toBe(false);
  });

  it('lets an owner call their credit card a credit card', () => {
    expect(containsTier1Term('Add a credit card')).toBe(false);
    expect(containsTier1Term('Credit cards')).toBe(false);
    // But the carve-out is a phrase, not a licence for the word.
    expect(findTier1Terms('Credit the account')).toContain('credit');
    expect(findTier1Terms('A credit balance of 500')).toContain('credit');
  });
});

/**
 * ══════════════════════════════════════════════════════════════════════
 *  The rendered code, not the phrase.
 * ══════════════════════════════════════════════════════════════════════
 *
 * §13.3 bans "account code or number", and the guard only ever matched the
 * *words*. No screen says "account code" — screens render `6900`. So
 * `"Office Expenses (6900)"` passed, which is exactly the leak DD-01 exists
 * to prevent ("Categories only. The underlying account is visible on tap in
 * the learning layer.").
 */
describe('a rendered GL code is the banned thing, not the words "account code"', () => {
  it.each([
    'Office Expenses (6900)',
    'Tooling & Subscriptions (6200)',
    '6900 Office Expenses',
    '1200 Money owed to you',
    '6900',
  ])('flags %j', (text) => {
    expect(findTier1Terms(text)).toContain('account code or number');
  });

  /**
   * The precision half. A guard that fires on every rendered year gets
   * suppressed, and a suppressed guard catches nothing at all.
   */
  it.each([
    // 1900–2099 is read as a year. The chart of accounts runs 1100–7300
    // and jumps 1500 → 2100, so nothing real is lost; see the constant.
    'Depreciation (2026)',
    '2026',
    // Money is never bare digits — it carries a separator, a decimal or a
    // symbol, none of which the shapes admit.
    '৳ 6,900',
    '6900.00',
    'You spent 6900 taka in total',
    // Four digits inside a longer number are not a code.
    'Reference 690012',
  ])('does not flag %j', (text) => {
    expect(findTier1Terms(text)).not.toContain('account code or number');
  });

  it('still flags the words, so the new shape did not replace the old rule', () => {
    expect(findTier1Terms('Enter the account code')).toContain('account code or number');
  });

  it('reports the code once, not twice, when the words are there too', () => {
    expect(
      findTier1Terms('Account code 6900').filter((t) => t === 'account code or number'),
    ).toHaveLength(1);
  });
});

describe('findTier1Violations — the DOM guard behind V-01b', () => {
  it('reads visible text', () => {
    const violations = findTier1Violations(html('<p>Every event on the ledger</p>'));
    expect(violations.map((v) => v.term)).toEqual(['ledger']);
    expect(violations[0]!.source).toBe('text');
  });

  it('reads text a person would only ever hear or see on hover', () => {
    const violations = findTier1Violations(
      html('<button aria-label="Open the journal"></button><img alt="Trial balance chart" />'),
    );
    expect(violations.map((v) => v.term).sort()).toEqual(['journal', 'trial balance']);
    expect(violations.every((v) => v.source.startsWith('attribute:'))).toBe(true);
  });

  it('ignores plumbing that nobody reads — ids, classes and routes', () => {
    // M-05 requires one route per screen across both modes, so `/journal`
    // keeps its path in Simple mode by design; an href is not interface copy.
    expect(
      findTier1Violations(
        html('<a href="/journal" id="journal-link" class="ledger-row" data-x="debit">Timeline</a>'),
      ),
    ).toEqual([]);
  });

  /**
   * **V-01b, stated as an assertion.** Reduced opacity, `visibility: hidden`
   * and `sr-only` all leave the words in the document, where they are still
   * selected, still copied, still printed and still read aloud. The rule is
   * absence, and this is the test that tells the difference.
   */
  it('still catches a Tier 1 term that was hidden instead of removed', () => {
    expect(
      findTier1Violations(html('<span class="opacity-0">Trial balance</span>')).map((v) => v.term),
    ).toEqual(['trial balance']);
    expect(
      findTier1Violations(html('<span class="sr-only">Trial balance</span>')).map((v) => v.term),
    ).toEqual(['trial balance']);
    expect(
      findTier1Violations(html('<span style="display:none">Trial balance</span>')).map(
        (v) => v.term,
      ),
    ).toEqual(['trial balance']);
    expect(
      findTier1Violations(html('<span aria-hidden="true">Trial balance</span>')).map((v) => v.term),
    ).toEqual(['trial balance']);
    // Removed from the DOM is the only thing that passes.
    expect(findTier1Violations(html('<span></span>'))).toEqual([]);
  });

  it('skips script and style content, which is not interface copy', () => {
    expect(
      findTier1Violations(html('<style>.ledger{color:red}</style><script>var journal=1</script>')),
    ).toEqual([]);
  });

  it('reports a failure a reviewer can act on', () => {
    const message = describeTier1Violations(findTier1Violations(html('<p>Post to the ledger</p>')));
    expect(message).toContain('ledger');
    expect(message).toContain('Post to the ledger');
  });
});

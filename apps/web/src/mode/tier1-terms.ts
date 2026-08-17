/**
 * Document 8 §13.3 Tier 1 — the fourteen terms that are hard-banned in
 * Simple mode, with no exceptions, and rule V-01 which enforces them.
 *
 * > "No Tier 1 term appears anywhere in Simple mode — including in error
 * > messages, empty states, tooltips, emails, notifications, navigation
 * > labels and PDF exports. This is the most frequently violated rule in
 * > products of this kind, and the violations are almost always in error
 * > text and navigation, because both are written last and reviewed least."
 *
 * Which is why this file exists as *code* rather than as a review checklist.
 * `findTier1Violations()` walks a rendered DOM tree, so the guard sees what
 * the user sees — including strings composed at runtime, strings that came
 * from a component nobody remembered to review, and strings inside an empty
 * or error state that only renders under a condition a human reviewer never
 * hit.
 */

/** The fourteen, verbatim from §13.3, in the order the specification lists them. */
export const TIER_1_TERMS = [
  'debit',
  'credit',
  'journal',
  'journal entry',
  'ledger',
  'general ledger',
  'trial balance',
  'account code or number',
  'posting',
  'T-account',
  'normal balance',
  'contra',
  'accrual',
  'double-entry',
] as const;

export type Tier1Term = (typeof TIER_1_TERMS)[number];

interface Tier1Pattern {
  /** Which of the fourteen this pattern enforces. */
  term: Tier1Term;
  pattern: RegExp;
}

/**
 * Inflections count. "Debited", "postings" and "journals" are the same
 * offence as the citation form — a rule that only catches the dictionary
 * headword catches almost nothing in real copy.
 *
 * Word boundaries do the discriminating: `\bcredit\b` does not fire on
 * *creditor*, `\bcontra\b` does not fire on *contract*, `\bpost\b` does not
 * fire on *postal*. "Journal entry" and "general ledger" need no pattern of
 * their own — `journal` and `ledger` already cover them, and a separate
 * pattern would only double-report the same string.
 */
const TIER_1_PATTERNS: readonly Tier1Pattern[] = [
  { term: 'debit', pattern: /\bdebit(s|ed|ing)?\b/i },
  { term: 'credit', pattern: /\bcredit(s|ed|ing)?\b/i },
  { term: 'journal', pattern: /\bjournals?\b/i },
  { term: 'ledger', pattern: /\bledgers?\b/i },
  { term: 'trial balance', pattern: /\btrial balances?\b/i },
  { term: 'account code or number', pattern: /\baccount (code|number)s?\b/i },
  { term: 'posting', pattern: /\bpost(s|ed|ing|ings)?\b/i },
  { term: 'T-account', pattern: /\bt-accounts?\b/i },
  { term: 'normal balance', pattern: /\bnormal balances?\b/i },
  { term: 'contra', pattern: /\bcontra\b/i },
  { term: 'accrual', pattern: /\baccruals?\b/i },
  { term: 'double-entry', pattern: /\bdouble[- ]entry\b/i },
];

/**
 * ══════════════════════════════════════════════════════════════════════
 *  "Account code or number" — the *number*, not just the phrase.
 * ══════════════════════════════════════════════════════════════════════
 *
 * The pattern above catches a screen that says the words "account code".
 * No screen says that. What screens actually do is **render the code**, and
 * `"Office Expenses (6900)"` passed this guard for as long as it existed —
 * which is the whole failure mode §13.3 is describing, because the banned
 * thing is the four digits, not the label on them. DD-01 says it outright:
 * "Categories only. The underlying account is visible on tap in the
 * learning layer."
 *
 * Three shapes, and they are the three the product actually renders:
 *
 *   `Office Expenses (6900)`   — the picker's option text
 *   `6900 Office Expenses`     — a list leading with the code
 *   `6900`                     — a table cell that is only the code
 *
 * ── The year problem, and how it is settled ────────────────────────────
 *
 * A four-digit number is ambiguous: 2026 is a year and 2100 is Accounts
 * Payable. Guessing from context is not reliable, so the rule is arithmetic
 * and stated: **1900–2099 is read as a year, never as a code.** The chart
 * of accounts runs 1100–7300 and has no code in that band (it jumps 1500 →
 * 2100), so today this costs nothing; if a code is ever minted in the
 * 1900s or 2000s, this guard will not see it and the constant below is
 * where to say so. That is a deliberate, bounded blind spot, chosen over a
 * guard that cries wolf on every rendered year and gets suppressed.
 *
 * Amounts are not at risk: money renders with a separator, a decimal or a
 * currency symbol, none of which these patterns admit.
 */
const ACCOUNT_CODE_SHAPES: readonly RegExp[] = [
  // `Name (6900)` — a word, then a parenthesised code.
  /\p{L}[^()]*\(\s*(\d{4})\s*\)/gu,
  // `6900 Name` — a code leading a line, then a word.
  /(?:^|[\n•·|])\s*(\d{4})\s+\p{L}/gu,
  // A cell, a chip or an option whose entire content is the code.
  /^\s*(\d{4})\s*$/gu,
];

/** 1900–2099: read as a year. See the note above for why this is a range
 * and not a heuristic. */
function isYearLike(digits: string): boolean {
  const value = Number(digits);
  return value >= 1900 && value <= 2099;
}

/** True when the string renders what a reader would see as a GL code. */
export function containsRenderedAccountCode(text: string): boolean {
  for (const shape of ACCOUNT_CODE_SHAPES) {
    // Each regex is `g`, so reset before reuse — a shared `lastIndex` is
    // the classic way a guard silently starts skipping matches.
    shape.lastIndex = 0;
    let match = shape.exec(text);
    while (match) {
      const digits = match[1];
      if (digits && !isYearLike(digits)) return true;
      match = shape.exec(text);
    }
  }
  return false;
}

/**
 * The one deliberate carve-out, and it is a carve-out from the *word*, not
 * from the rule.
 *
 * A shop owner's card is a credit card. The object is not the accounting
 * concept, the owner has called it that their whole life, and refusing to
 * print the words on a screen that lists where they keep money would make
 * the product wrong rather than plain. §13.3's own reasoning applies: a user
 * who reads "credit card" has not met the accounting term *credit* and has
 * not been failed by the interface.
 *
 * It is spelled as a phrase, not as a general "credit is sometimes fine"
 * escape hatch, so "credit balance" and "credit the account" still fail.
 */
const ALLOWED_PHRASES: readonly RegExp[] = [/\bcredit cards?\b/gi, /\bcredit note\b/gi];

function stripAllowedPhrases(text: string): string {
  let result = text;
  for (const phrase of ALLOWED_PHRASES) {
    result = result.replace(phrase, ' ');
  }
  return result;
}

/** Every Tier 1 term present in a single string. */
export function findTier1Terms(text: string): Tier1Term[] {
  const haystack = stripAllowedPhrases(text);
  const found: Tier1Term[] = [];
  for (const { term, pattern } of TIER_1_PATTERNS) {
    if (pattern.test(haystack)) found.push(term);
  }
  // Reported under the same term as the words: a reader who sees "6900"
  // and a reader who sees "account code" have met the same banned thing.
  if (!found.includes('account code or number') && containsRenderedAccountCode(haystack)) {
    found.push('account code or number');
  }
  return found;
}

export function containsTier1Term(text: string): boolean {
  return findTier1Terms(text).length > 0;
}

export interface Tier1Violation {
  term: Tier1Term;
  /** The offending string, trimmed and collapsed for a readable failure. */
  text: string;
  /** Where it came from: a text node, or the named attribute. */
  source: 'text' | `attribute:${string}`;
}

/**
 * Attributes that a person actually reads or hears.
 *
 * Ids, class names, `data-*` and `href` are deliberately **not** scanned.
 * A route is not interface copy: M-05 requires Simple and Accounting to
 * share one route per screen ("Simple's 'Money owed to you' and Accounting's
 * '1200 Accounts Receivable' are the same route"), so `/journal` has to keep
 * its name in both modes or the mode switch would break the thing it is
 * supposed to preserve. Likewise `htmlFor="journal-reference-search"` is
 * plumbing between a label and an input, not something anyone reads.
 */
const READABLE_ATTRIBUTES = [
  'aria-label',
  'aria-description',
  'aria-placeholder',
  'aria-roledescription',
  'aria-valuetext',
  'alt',
  'title',
  'placeholder',
] as const;

const SKIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);

/**
 * The ONE sanctioned exemption from V-01, and it is narrow on purpose.
 *
 * V-02 says the Accounting term must stay *available* in Simple mode via the
 * learning layer, because "hiding the vocabulary entirely would prevent the
 * user ever learning it". So a glossary entry, and a tooltip's "Also called:"
 * line, legitimately NAME a Tier 1 term — that naming is the feature.
 *
 * An element opting out carries `data-accounting-term`, and the exemption
 * covers **that element's subtree only**. It is deliberately not a
 * page-level or component-level bypass: the prose *around* a named term is
 * still guarded, so "Also called: Journal entry" passes while "this posts a
 * journal entry" beside it still fails.
 *
 * Marking it in the DOM rather than hard-coding a route also keeps the
 * exemption auditable — `grep data-accounting-term` lists every place the
 * product is allowed to say one of these words in Simple mode.
 */
const V02_EXEMPT_ATTRIBUTE = 'data-accounting-term';

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Walks a rendered subtree and returns every Tier 1 term a user could read,
 * copy, print or hear.
 *
 * **Why the DOM and not the source (V-01b).** Content that must not appear in
 * a mode is *removed from the DOM*, not dimmed and not `sr-only`: reduced
 * opacity is still selectable, still copied, still printed, and still read
 * aloud by a screen reader, so it hides the text from exactly the users who
 * could most easily have ignored it and leaves it in place for the ones who
 * cannot. A guard that read JSX source could not tell the two apart. This one
 * asserts *absence*, which is the only thing V-01b accepts.
 */
export function findTier1Violations(root: Element): Tier1Violation[] {
  const violations: Tier1Violation[] = [];
  const seen = new Set<string>();

  const push = (term: Tier1Term, text: string, source: Tier1Violation['source']) => {
    const key = `${source}|${term}|${text}`;
    if (seen.has(key)) return;
    seen.add(key);
    violations.push({ term, text, source });
  };

  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) => {
      const element = node as Element;
      if (SKIPPED_TAGS.has(element.tagName)) return NodeFilter.FILTER_REJECT;
      // FILTER_REJECT, not FILTER_SKIP: the exemption covers the subtree.
      if (element.hasAttribute(V02_EXEMPT_ATTRIBUTE)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const visit = (element: Element) => {
    for (const attribute of READABLE_ATTRIBUTES) {
      const value = element.getAttribute(attribute);
      if (!value) continue;
      for (const term of findTier1Terms(value)) {
        push(term, collapse(value), `attribute:${attribute}`);
      }
    }
    for (const child of Array.from(element.childNodes)) {
      if (child.nodeType !== child.TEXT_NODE) continue;
      const text = collapse(child.textContent ?? '');
      if (!text) continue;
      for (const term of findTier1Terms(text)) {
        push(term, text, 'text');
      }
    }
  };

  if (!SKIPPED_TAGS.has(root.tagName)) visit(root);
  let current = walker.nextNode();
  while (current) {
    visit(current as Element);
    current = walker.nextNode();
  }

  return violations;
}

/** A failure message a reviewer can act on without opening a debugger. */
export function describeTier1Violations(violations: readonly Tier1Violation[]): string {
  return violations
    .map((v) => `  • "${v.term}" in ${v.source}: ${JSON.stringify(v.text)}`)
    .join('\n');
}

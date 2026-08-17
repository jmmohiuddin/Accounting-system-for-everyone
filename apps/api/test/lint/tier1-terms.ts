/**
 * Document 8 §13.3 Tier 1 — the fourteen terms hard-banned from Simple mode,
 * and rule V-01 which enforces them.
 *
 * ── Why this file is a copy ─────────────────────────────────────────────
 *
 * `apps/web/src/mode/tier1-terms.ts` owns the same vocabulary. This is a
 * deliberate duplicate rather than a shared import, for two reasons:
 *
 *   1. The web module's real payload is `findTier1Violations(root: Element)`
 *      — a DOM walker. Importing it into the API would drag a browser type
 *      surface into a Node-only workspace that has no `lib.dom`.
 *   2. The two guards catch structurally different things and must be able
 *      to fail independently. The web guard asserts on a RENDERED tree, so
 *      it only ever sees strings a test actually rendered. A backend error
 *      message reaches the user through
 *      `{error instanceof ApiError ? error.message : …}` — it is never in
 *      the DOM at the moment the web guard runs, because it only exists
 *      after a request has failed. That is the exact gap this file closes.
 *
 * The VOCABULARY is the shared thing and it is copied verbatim, including
 * the inflection handling and the "credit card" carve-out, so a term added
 * on one side is a one-line change on the other. If `packages/shared` ever
 * grows a copy/vocabulary module (today it holds only DTOs, enums and
 * events), that is the natural home and both copies should collapse into it.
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
  term: Tier1Term;
  pattern: RegExp;
}

/**
 * Inflections count — "debited", "postings" and "journals" are the same
 * offence as the citation form. Word boundaries do the discriminating:
 * `\bcredit\b` does not fire on *creditor*, `\bcontra\b` does not fire on
 * *contract*, `\bpost\b` does not fire on *postal*. "Journal entry" and
 * "general ledger" need no pattern of their own — `journal` and `ledger`
 * already cover them.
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
 * The one deliberate carve-out, and it is a carve-out from the *word*, not
 * from the rule. A shop owner's card is a credit card; the object is not the
 * accounting concept. Spelled as a phrase, not as a general escape hatch, so
 * "credit balance" and "credit the account" still fail. Kept identical to
 * the web list.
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
  return found;
}

export function containsTier1Term(text: string): boolean {
  return findTier1Terms(text).length > 0;
}

/**
 * An internal rule, invariant or requirement identifier — BR-02, PL-01,
 * INV-04, AUD-04, WD-02, AT-02, V-01, the `DB-01` half of TR-DB-01.
 *
 * These are real and they must stay reachable, but they belong in a log line
 * or a structured field, never in a sentence shown to a shop owner: "BR-02"
 * tells the person holding the phone nothing about what to do next.
 *
 * Two or three digits, which covers every identifier in Documents 1–8 —
 * the two-digit rules and invariants, and the three-digit requirement ids
 * (FR-144). That precision is load-bearing: the user-visible reference
 * numbers this codebase generates are `JE-2026-000001`, `INV-2026-000001`
 * and `BILL-2026-000001`, all of which have a four-digit year in that
 * position and so cannot match. A looser `\d+` would flag every invoice
 * number the product prints.
 */
const RULE_ID_PATTERN = /\b[A-Z]{1,5}-\d{2,3}\b/;

export function findRuleIds(text: string): string[] {
  const global = new RegExp(RULE_ID_PATTERN.source, 'g');
  return Array.from(new Set(text.match(global) ?? []));
}

export function containsRuleId(text: string): boolean {
  return RULE_ID_PATTERN.test(text);
}

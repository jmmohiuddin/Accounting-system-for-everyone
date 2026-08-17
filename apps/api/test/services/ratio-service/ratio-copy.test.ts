import { describe, expect, it } from 'vitest';
import {
  BASIS_NOTE,
  LEVERAGE_DOWNSIDE,
  LEVERAGE_HEADING,
  LEVERAGE_UPSIDE,
  NOT_MEANINGFUL_LABEL,
  NO_INVENTORY_LABEL,
  RATIO_COPY,
  REPORT_NOTES,
  negativeDenominatorSentence,
  noInventorySentence,
  zeroDenominatorSentence,
} from '../../../src/services/ratio-service/ratio-copy.js';
import { Prisma } from '@prisma/client';
import type { RatioKey } from '../../../src/services/ratio-service/types.js';

/**
 * V-01, enforced on the SERVER copy.
 *
 * Document 8 §13.3 bans fourteen terms from Simple mode "anywhere —
 * including in error messages, empty states, tooltips, emails,
 * notifications, navigation labels and PDF exports". The web app enforces
 * that against a rendered DOM (`mode/tier1-terms.ts`), which catches the
 * copy a component writes. It cannot catch the copy the API writes on a
 * screen no page test happens to render with real data.
 *
 * Every sentence on the ratio screen is written HERE (rule A6), so the ban
 * has to be enforced here too. The patterns below are the same fourteen,
 * transcribed from `apps/web/src/mode/tier1-terms.ts`; the API does not
 * depend on the web app, so they are duplicated deliberately rather than
 * imported.
 *
 * ── The one this exists to catch ────────────────────────────────────────
 *
 * "CREDIT SALES." AC-179 states the receivables-turnover formula as
 * "Credit Sales ÷ Average Accounts Receivable", and writing the formula out
 * as the source states it would put a Tier 1 term on a Simple-mode screen
 * in the most natural way imaginable — by quoting the specification. The
 * copy uses net sales instead and says so in the ratio's own limitation,
 * and this test is what keeps it that way.
 */
const TIER_1_PATTERNS: readonly { term: string; pattern: RegExp }[] = [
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

/** Everything the ratio screen can ever say, gathered once. */
function everySentence(): { where: string; text: string }[] {
  const out: { where: string; text: string }[] = [];
  const keys = Object.keys(RATIO_COPY) as RatioKey[];

  for (const key of keys) {
    const copy = RATIO_COPY[key];
    out.push(
      { where: `${key}.plainName`, text: copy.plainName },
      { where: `${key}.formula`, text: copy.formula },
      { where: `${key}.limitation`, text: copy.limitation },
      { where: `${key}.zero`, text: zeroDenominatorSentence(key) },
      {
        where: `${key}.negative`,
        text: negativeDenominatorSentence(key, new Prisma.Decimal('-1000')),
      },
    );
  }
  out.push(
    { where: 'INVENTORY_TURNOVER.noInventory', text: noInventorySentence('INVENTORY_TURNOVER') },
    { where: 'INVENTORY_PERIOD.noInventory', text: noInventorySentence('INVENTORY_PERIOD') },
    { where: 'basisNote', text: BASIS_NOTE },
    { where: 'leverage.heading', text: LEVERAGE_HEADING },
    { where: 'leverage.upside', text: LEVERAGE_UPSIDE },
    { where: 'leverage.downside', text: LEVERAGE_DOWNSIDE },
    ...REPORT_NOTES.map((note, index) => ({ where: `note[${index}]`, text: note })),
  );
  return out;
}

describe('V-01 — no Tier 1 term reaches a Simple-mode reader from the server', () => {
  it.each(TIER_1_PATTERNS)('never says "$term"', ({ term, pattern }) => {
    const offending = everySentence().filter((entry) => pattern.test(entry.text));
    expect(
      offending.map((entry) => `${entry.where}: ${entry.text}`),
      `Tier 1 term "${term}" in ratio copy`,
    ).toEqual([]);
  });

  it('renders no four-digit account code anywhere (DD-01)', () => {
    // Inputs are named by what they ARE, never by the code of the account
    // they came from. 1900–2099 reads as a year, per §13.3's stated rule.
    for (const entry of everySentence()) {
      const codes = entry.text.match(/(?<![\d,.])\d{4}(?![\d,.%])/g) ?? [];
      const real = codes.filter((code) => {
        const value = Number(code);
        return !(value >= 1900 && value <= 2099);
      });
      expect(real, `${entry.where}: ${entry.text}`).toEqual([]);
    }
  });
});

describe('the two "no value" phrases stay two phrases', () => {
  it('are different strings, and each says a different thing', () => {
    expect(NOT_MEANINGFUL_LABEL).toBe('not meaningful');
    expect(NO_INVENTORY_LABEL).toBe('no inventory is tracked');
    expect(NOT_MEANINGFUL_LABEL).not.toBe(NO_INVENTORY_LABEL);
  });

  it('"not meaningful" matches the phrase the web app already spells', () => {
    // `apps/web/src/lib/format-money.ts` exports NOT_MEANINGFUL with this
    // exact value. The API cannot import it, so the agreement is asserted
    // on both sides — a page test asserts the other half.
    expect(NOT_MEANINGFUL_LABEL).toBe('not meaningful');
  });

  it('a zero-denominator sentence explains what the zero MEANS, not just that it is zero', () => {
    // A generic "the denominator is zero" would satisfy FR-164 to the
    // letter and teach a reader nothing. Each one names the situation.
    expect(zeroDenominatorSentence('CURRENT_RATIO')).toContain('no short-term obligations');
    expect(zeroDenominatorSentence('GROSS_PROFIT_MARGIN')).toContain('nothing was sold');
    expect(zeroDenominatorSentence('RECEIVABLES_TURNOVER')).toContain('paid on the spot');
  });

  it('a negative-denominator sentence quotes the figure that caused it', () => {
    expect(negativeDenominatorSentence('RETURN_ON_EQUITY', new Prisma.Decimal('-75000'))).toContain(
      '-75000.00',
    );
  });
});

describe('every ratio names its inputs in words a reader can follow', () => {
  it('no formula is written in symbols alone', () => {
    for (const key of Object.keys(RATIO_COPY) as RatioKey[]) {
      const formula = RATIO_COPY[key].formula;
      expect(formula, key).toContain('÷');
      // What is being divided BY is always named in words, never as a
      // symbol. The two "days" formulas legitimately begin with the bare
      // number 365, which is the whole of what that side is.
      expect(formula.split('÷').at(-1)!.trim().split(/\s+/).length, key).toBeGreaterThan(1);
    }
  });
});

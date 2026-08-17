import { describe, expect, it } from 'vitest';
import type { JournalEntryType } from '@nfos/shared';
import {
  ALL_ENTRY_TYPES,
  entryTypeBadgeVariant,
  entryTypeLabel,
  POSTABLE_ENTRY_TYPES,
  POSTABLE_ENTRY_TYPE_DESCRIPTIONS,
  POSTABLE_ENTRY_TYPE_LABELS,
} from './journal-entry-type.js';

/**
 * ── Why these assertions are exact, and the previous ones were not ───────
 *
 * This file used to check the two tables with `toBeTruthy()` and the postable
 * list with a block of `not.toContain`. Both shapes are green against a
 * broken product:
 *
 * - `expect(POSTABLE_ENTRY_TYPE_LABELS[kind]).toBeTruthy()` passes if every
 *   label is the raw enum string. A test whose own title is "never raw enum
 *   text" was asserting only that the string was non-empty.
 * - An all-`not.toContain` suite says what must be absent and never what must
 *   be present, so deleting `'expense'` from `POSTABLE_ENTRY_TYPES` would take
 *   the Record flow's single most-used action off the picker — and off
 *   `record-actions.ts`, `FORM_BY_KIND` and the Money-Out group with it — with
 *   every test in this file still passing.
 *
 * So each table is asserted whole, with `toEqual`. The cost is that adding a
 * type means editing this file; that is the point. These lists are the
 * contract between the ledger and the only screen that can post to it, and a
 * silent change to either end is the failure being guarded against.
 */

describe('entryTypeLabel', () => {
  it('gives every entry type the plain-language label it renders on a badge, never raw enum text', () => {
    const labels = Object.fromEntries(
      ALL_ENTRY_TYPES.map((type) => [type, entryTypeLabel(type)]),
    ) as Record<JournalEntryType, string>;

    expect(labels).toEqual({
      REVENUE: 'Income',
      EXPENSE: 'Expense',
      CAPITAL_CONTRIBUTION: 'Capital Investment',
      CAPITAL_RETURN: 'Capital Return',
      PROFIT_WITHDRAWAL: 'Profit Withdrawal',
      FORMAL_EQUITY_ADJUSTMENT: 'Formal Equity Adjustment',
      TRANSFER: 'Transfer',
      ASSET_CONVERSION: 'Asset Conversion',
      ASSET_DISPOSAL: 'Asset Disposal',
      FOUNDER_LOAN: 'Founder Loan',
      FOUNDER_LOAN_REPAYMENT: 'Founder Loan Repayment',
      OPENING_BALANCE: 'Opening Balance',
      REVERSAL: 'Reversal',
      MANUAL_JOURNAL: 'Manual Entry',
    });
  });

  /**
   * The structural version of the rule above, so a type added later cannot
   * pass by being labelled with a prettied-up version of its own enum name.
   * SCREAMING_SNAKE_CASE is what leaks when someone wires a new type up and
   * forgets the label table.
   */
  it('never renders a label that is the enum constant in disguise', () => {
    for (const type of ALL_ENTRY_TYPES) {
      const label = entryTypeLabel(type);
      expect(label).not.toBe(type);
      expect(label).not.toMatch(/_/);
      expect(label).not.toMatch(/^[A-Z]+$/);
    }
  });
});

describe('entryTypeBadgeVariant', () => {
  /**
   * Asserted whole rather than "every type has some variant". The variant is
   * the only colour signal on a Journal row, so a type quietly changing from
   * `outline` to `destructive` changes what a reader believes happened —
   * §3.4: colour carries financial meaning here, and a truthiness check sees
   * none of it.
   */
  it('assigns each entry type its documented badge variant', () => {
    const variants = Object.fromEntries(
      ALL_ENTRY_TYPES.map((type) => [type, entryTypeBadgeVariant(type)]),
    );

    expect(variants).toEqual({
      REVENUE: 'success',
      EXPENSE: 'secondary',
      CAPITAL_CONTRIBUTION: 'success',
      CAPITAL_RETURN: 'secondary',
      PROFIT_WITHDRAWAL: 'secondary',
      FORMAL_EQUITY_ADJUSTMENT: 'warning',
      TRANSFER: 'outline',
      ASSET_CONVERSION: 'secondary',
      ASSET_DISPOSAL: 'secondary',
      FOUNDER_LOAN: 'warning',
      FOUNDER_LOAN_REPAYMENT: 'outline',
      OPENING_BALANCE: 'outline',
      REVERSAL: 'destructive',
      MANUAL_JOURNAL: 'warning',
    });
  });

  it('gives REVERSAL the destructive variant — it is the one truly irreversible status', () => {
    expect(entryTypeBadgeVariant('REVERSAL')).toBe('destructive');
  });
});

describe('POSTABLE_ENTRY_TYPES', () => {
  /**
   * The positive assertion the old suite was missing entirely.
   *
   * `POSTABLE_ENTRY_TYPES` is the compile-time seed for `FORM_BY_KIND` in
   * `journal-new-entry-page.tsx` and for the exhaustiveness check in
   * `record-actions.ts`. Removing an entry does not break either — it makes
   * both smaller — so the action simply disappears from Record. Naming the
   * whole list here is what turns that into a failing test.
   */
  it('offers exactly the eight actions that post through /journal/* directly', () => {
    expect([...POSTABLE_ENTRY_TYPES]).toEqual([
      'expense',
      'income',
      'transfer',
      'capital-investment',
      'capital-return',
      'profit-withdrawal',
      'vendor-payment',
      'client-payment',
    ]);
  });

  it('labels and describes each one in words, not in the API’s own identifiers', () => {
    expect(POSTABLE_ENTRY_TYPE_LABELS).toEqual({
      expense: 'Expense',
      income: 'Income',
      transfer: 'Transfer',
      'capital-investment': 'Capital Investment',
      'capital-return': 'Capital Return',
      'profit-withdrawal': 'Profit Withdrawal',
      'vendor-payment': 'Vendor Payment',
      'client-payment': 'Client Payment',
    });

    // Descriptions are sentences, so they are checked by shape rather than
    // duplicated verbatim — a copy edit should not fail a test, but a
    // description that is the kebab-case key, or a stub, must. Hyphens are
    // not disqualifying: "A one-off payment to a named vendor" is prose.
    for (const kind of POSTABLE_ENTRY_TYPES) {
      const description = POSTABLE_ENTRY_TYPE_DESCRIPTIONS[kind];
      expect(description).not.toBe(kind);
      expect(description).not.toContain(kind);
      expect(description.length).toBeGreaterThan(20);
      expect(description).toMatch(/\.$/);
    }
  });

  it('never includes a backend-only type (REVERSAL, OPENING_BALANCE, FORMAL_EQUITY_ADJUSTMENT)', () => {
    expect(POSTABLE_ENTRY_TYPES).not.toContain('reversal');
    expect(POSTABLE_ENTRY_TYPES).not.toContain('opening-balance');
    // The four closing entries post as FORMAL_EQUITY_ADJUSTMENT and are
    // produced only by Close Service, never by this picker.
    expect(POSTABLE_ENTRY_TYPES).not.toContain('formal-equity-adjustment');
  });

  it('never includes asset-conversion/asset-disposal — Company Asset Register (Architecture §13, founder decision 2026-07-27) is their only atomic entry point', () => {
    expect(POSTABLE_ENTRY_TYPES).not.toContain('asset-conversion');
    expect(POSTABLE_ENTRY_TYPES).not.toContain('asset-disposal');
  });

  it('never includes subscription-payment — the Subscriptions & Renewals Register (Architecture §15, founder decision 2026-07-30) is its only atomic entry point', () => {
    expect(POSTABLE_ENTRY_TYPES).not.toContain('subscription-payment');
  });
});

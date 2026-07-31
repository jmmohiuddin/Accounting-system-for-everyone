import { describe, expect, it } from 'vitest';
import {
  entryTypeBadgeVariant,
  entryTypeLabel,
  POSTABLE_ENTRY_TYPES,
  POSTABLE_ENTRY_TYPE_DESCRIPTIONS,
  POSTABLE_ENTRY_TYPE_LABELS,
} from './journal-entry-type.js';

describe('entryTypeLabel', () => {
  it('maps every JournalEntryType to a plain-language label, never raw enum text', () => {
    expect(entryTypeLabel('REVENUE')).toBe('Income');
    expect(entryTypeLabel('EXPENSE')).toBe('Expense');
    expect(entryTypeLabel('REVERSAL')).toBe('Reversal');
    expect(entryTypeLabel('CAPITAL_CONTRIBUTION')).toBe('Capital Investment');
  });
});

describe('entryTypeBadgeVariant', () => {
  it('gives REVERSAL the destructive variant — it is the one truly irreversible status', () => {
    expect(entryTypeBadgeVariant('REVERSAL')).toBe('destructive');
  });

  it('gives every type some variant (no undefined fallthrough)', () => {
    const types: Parameters<typeof entryTypeBadgeVariant>[0][] = [
      'REVENUE',
      'EXPENSE',
      'CAPITAL_CONTRIBUTION',
      'CAPITAL_RETURN',
      'PROFIT_ALLOCATION',
      'LOSS_ALLOCATION',
      'PROFIT_WITHDRAWAL',
      'FORMAL_EQUITY_ADJUSTMENT',
      'TRANSFER',
      'ASSET_CONVERSION',
      'ASSET_DISPOSAL',
      'FOUNDER_LOAN',
      'FOUNDER_LOAN_REPAYMENT',
      'OPENING_BALANCE',
      'REVERSAL',
    ];
    for (const type of types) {
      expect(entryTypeBadgeVariant(type)).toBeTruthy();
    }
  });
});

describe('POSTABLE_ENTRY_TYPES', () => {
  it('has a label and description for every postable kind', () => {
    for (const kind of POSTABLE_ENTRY_TYPES) {
      expect(POSTABLE_ENTRY_TYPE_LABELS[kind]).toBeTruthy();
      expect(POSTABLE_ENTRY_TYPE_DESCRIPTIONS[kind]).toBeTruthy();
    }
  });

  it('never includes a backend-only type (REVERSAL, OPENING_BALANCE, sweeps)', () => {
    expect(POSTABLE_ENTRY_TYPES).not.toContain('reversal');
    expect(POSTABLE_ENTRY_TYPES).not.toContain('opening-balance');
    expect(POSTABLE_ENTRY_TYPES).not.toContain('profit-allocation');
  });

  it('never includes asset-conversion/asset-disposal — Company Asset Register (Architecture §13, founder decision 2026-07-27) is their only atomic entry point', () => {
    expect(POSTABLE_ENTRY_TYPES).not.toContain('asset-conversion');
    expect(POSTABLE_ENTRY_TYPES).not.toContain('asset-disposal');
  });

  it('never includes subscription-payment — the Subscriptions & Renewals Register (Architecture §15, founder decision 2026-07-30) is its only atomic entry point', () => {
    expect(POSTABLE_ENTRY_TYPES).not.toContain('subscription-payment');
  });
});

import { describe, expect, it } from 'vitest';
import type { MoneyDepositDto, OfficeExpenseDto, TimelineEntryDto } from '@nfos/shared';
import { canOfferRepeat, resolveRepeatSource } from './repeat-source.js';

function entry(overrides: Partial<TimelineEntryDto> = {}): TimelineEntryDto {
  return {
    id: 'je-1',
    referenceNumber: 'JE-2026-000001',
    entryType: 'EXPENSE',
    date: '2026-07-01T00:00:00.000Z',
    description: 'Internet — July',
    amount: '-3500.00',
    founderId: 'f1',
    reversalOfEntryId: null,
    ...overrides,
  };
}

function expense(overrides: Partial<OfficeExpenseDto> = {}): OfficeExpenseDto {
  return {
    id: 'oe-1',
    date: '2026-07-01T00:00:00.000Z',
    category: 'Internet',
    description: 'Monthly broadband',
    amount: '3500.00',
    moneyAccountId: 'ma-bank',
    responsiblePerson: 'Maruf',
    note: 'Same plan as last month',
    journalEntryId: 'je-1',
    createdByFounderId: 'f1',
    archivedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    ...overrides,
  };
}

function deposit(overrides: Partial<MoneyDepositDto> = {}): MoneyDepositDto {
  return {
    id: 'md-1',
    date: '2026-07-01T00:00:00.000Z',
    amount: '20000.00',
    moneyAccountId: 'ma-bank',
    reason: 'OWNER_CAPITAL',
    relatedFounderId: 'f1',
    note: 'Top-up',
    journalEntryId: 'je-2',
    createdByFounderId: 'f1',
    archivedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('canOfferRepeat', () => {
  it('offers a repeat for the kinds of thing a founder actually does twice', () => {
    expect(canOfferRepeat(entry({ entryType: 'EXPENSE' }))).toBe(true);
    expect(canOfferRepeat(entry({ entryType: 'CAPITAL_CONTRIBUTION' }))).toBe(true);
  });

  it('never offers to repeat a correction', () => {
    // A reversal exists to cancel something. Repeating it would cancel the
    // same entry a second time, and a founder pressing "do this again" on a
    // fix means the original action, never the fix.
    expect(canOfferRepeat(entry({ entryType: 'REVERSAL' }))).toBe(false);
    expect(canOfferRepeat(entry({ reversalOfEntryId: 'je-0' }))).toBe(false);
  });

  it('never offers to repeat an opening balance', () => {
    // A business has one opening position by definition. A second one is
    // not something anybody meant to do.
    expect(canOfferRepeat(entry({ entryType: 'OPENING_BALANCE' }))).toBe(false);
  });

  it('is an allowlist, so a new kind of entry gets no repeat until someone decides it should', () => {
    // The safe direction for a control that writes to a permanent record:
    // a type nobody has thought about yet defaults to no button, rather
    // than to a form this module cannot fill.
    expect(canOfferRepeat(entry({ entryType: 'ASSET_DISPOSAL' }))).toBe(false);
    expect(canOfferRepeat(entry({ entryType: 'TRANSFER' }))).toBe(false);
    expect(canOfferRepeat(entry({ entryType: 'FORMAL_EQUITY_ADJUSTMENT' }))).toBe(false);
  });
});

describe('resolveRepeatSource', () => {
  it('fills the expense form from the register row, not from the timeline row', () => {
    // The Timeline row knows a description and an amount. It does not know
    // which bank the money left, what the founder called the category, or
    // who was responsible — and a guessed money location is a real entry
    // against the wrong account.
    const source = resolveRepeatSource(entry(), [expense()], []);

    expect(source).toEqual({
      kind: 'office-expense',
      values: {
        category: 'Internet',
        description: 'Monthly broadband',
        amount: '3500.00',
        moneyAccountId: 'ma-bank',
        responsiblePerson: 'Maruf',
        note: 'Same plan as last month',
      },
    });
  });

  it('carries the amount across, because that is the whole point', () => {
    // Rent and internet are the same figure every month. A repeat that
    // cleared the amount would leave the founder retyping the one field
    // they pressed the button to avoid retyping.
    const source = resolveRepeatSource(entry(), [expense({ amount: '12000.00' })], []);

    expect(source?.kind).toBe('office-expense');
    expect(source?.values.amount).toBe('12000.00');
  });

  it('carries no date, so a repeat lands in today rather than in a month that may be closed', () => {
    const source = resolveRepeatSource(entry(), [expense()], []);

    expect(source?.values).not.toHaveProperty('date');
  });

  it('fills the add-money form from a deposit, including which founder it was', () => {
    const source = resolveRepeatSource(entry({ id: 'je-2' }), [], [deposit()]);

    expect(source).toEqual({
      kind: 'money-deposit',
      values: {
        amount: '20000.00',
        moneyAccountId: 'ma-bank',
        reason: 'OWNER_CAPITAL',
        relatedFounderId: 'f1',
        note: 'Top-up',
      },
    });
  });

  it('turns a null note or description into an empty field, never into the word "null"', () => {
    const source = resolveRepeatSource(entry(), [expense({ description: null, note: null })], []);

    expect(source?.values).toMatchObject({ description: '', note: '' });
  });

  it('still resolves a row that has been archived', () => {
    // Archiving retires a row from the register's list. It does not mean
    // the founder never spent that money or will not spend it again.
    const source = resolveRepeatSource(
      entry(),
      [expense({ archivedAt: '2026-07-15T00:00:00.000Z' })],
      [],
    );

    expect(source?.kind).toBe('office-expense');
  });

  it('returns nothing when no register row owns the entry', () => {
    // The honest answer. Inventing a form here would mean inventing a money
    // location and a category, and recording those is worse than declining.
    expect(resolveRepeatSource(entry({ id: 'je-999' }), [expense()], [deposit()])).toBeNull();
  });

  it('returns nothing while the registers are still loading', () => {
    // `undefined` is "not read yet", which must not resolve to "nothing to
    // repeat" — that would race a slow fetch into the wrong dialog.
    expect(resolveRepeatSource(entry(), undefined, undefined)).toBeNull();
  });
});

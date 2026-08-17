import type { Account } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { applyRollup } from '../../../src/services/report-service/account-rollup.js';
import { figureOf, sumFigures } from '../../../src/services/report-service/statement-support.js';
import type { StatementFigure } from '../../../src/services/report-service/types.js';

/**
 * FR-11 — parent/subaccount rollup.
 *
 * `parentAccountId` has been stored, same-type-checked and cycle-checked
 * since the semantic-roles migration, and the Chart of Accounts form told
 * the founder that "a subaccount rolls up into its parent on every report".
 * Nothing rolled up: `report-service/` contained no reference to the field
 * at all, so a chart with subaccounts reported as if it were flat and the
 * only user-facing statement about the feature was false.
 */

function f(amount: string, comparative?: string): StatementFigure {
  return figureOf(
    new Prisma.Decimal(amount),
    comparative === undefined ? null : new Prisma.Decimal(comparative),
  );
}

function account(id: string, parentAccountId: string | null = null): Account {
  return { id, parentAccountId } as unknown as Account;
}

function line(accountId: string | null, amount: string, comparative?: string) {
  return { accountId, figure: f(amount, comparative) };
}

function index(...accounts: Account[]): Map<string, Account> {
  return new Map(accounts.map((a) => [a.id, a]));
}

describe('applyRollup', () => {
  it('leaves a flat chart exactly as it found it', () => {
    // The path almost every business takes. A feature that reorders a
    // statement for businesses that do not use it has cost everyone
    // something in exchange for nothing.
    const lines = [line('a', '100.00'), line('b', '50.00')];

    const rolled = applyRollup(lines, index(account('a'), account('b')));

    expect(rolled.map((l) => l.accountId)).toEqual(['a', 'b']);
    expect(rolled.every((l) => l.depth === 0)).toBe(true);
    expect(rolled.map((l) => l.rolledUpFigure.amount.toFixed(2))).toEqual(['100.00', '50.00']);
  });

  it('NEVER changes a line’s own figure, which is what keeps the section total right', () => {
    // The bug this design exists to make impossible. Folding a child into
    // its parent's `figure` while leaving both lines in the array
    // double-counts every child in `sumFigures(lines.map(l => l.figure))` —
    // and on the Balance Sheet the same mistake made symmetrically on both
    // sides still balances, so nothing would catch it.
    const lines = [line('parent', '100.00'), line('child', '40.00')];
    const before = sumFigures(
      lines.map((l) => l.figure),
      false,
    );

    const rolled = applyRollup(lines, index(account('parent'), account('child', 'parent')));
    const after = sumFigures(
      rolled.map((l) => l.figure),
      false,
    );

    expect(after.amount.toFixed(2)).toBe(before.amount.toFixed(2));
    expect(after.amount.toFixed(2)).toBe('140.00');
  });

  it('puts a child under its parent and totals the parent', () => {
    const lines = [line('child', '40.00'), line('parent', '100.00'), line('other', '7.00')];

    const rolled = applyRollup(
      lines,
      index(account('parent'), account('child', 'parent'), account('other')),
    );

    expect(rolled.map((l) => [l.accountId, l.depth])).toEqual([
      ['parent', 0],
      ['child', 1],
      ['other', 0],
    ]);
    expect(rolled[0]!.rolledUpFigure.amount.toFixed(2)).toBe('140.00');
    expect(rolled[0]!.figure.amount.toFixed(2)).toBe('100.00');
    expect(rolled[1]!.rolledUpFigure.amount.toFixed(2)).toBe('40.00');
  });

  it('rolls a grandchild all the way up', () => {
    // The hierarchy is validated for cycles but not for depth, so a chart
    // three levels deep is legal and a rollup that only looked one level
    // down would understate the top line.
    const lines = [line('top', '10.00'), line('mid', '20.00'), line('leaf', '30.00')];

    const rolled = applyRollup(
      lines,
      index(account('top'), account('mid', 'top'), account('leaf', 'mid')),
    );

    expect(rolled.map((l) => [l.accountId, l.depth])).toEqual([
      ['top', 0],
      ['mid', 1],
      ['leaf', 2],
    ]);
    expect(rolled[0]!.rolledUpFigure.amount.toFixed(2)).toBe('60.00');
    expect(rolled[1]!.rolledUpFigure.amount.toFixed(2)).toBe('50.00');
  });

  it('rolls up the comparative column too', () => {
    // A statement with a prior-period column has two figures per line, and
    // a rollup that only added the current one would produce a parent whose
    // two columns describe different sets of accounts.
    const lines = [line('parent', '100.00', '80.00'), line('child', '40.00', '30.00')];

    const rolled = applyRollup(lines, index(account('parent'), account('child', 'parent')));

    expect(rolled[0]!.rolledUpFigure.amount.toFixed(2)).toBe('140.00');
    expect(rolled[0]!.rolledUpFigure.comparativeAmount!.toFixed(2)).toBe('110.00');
  });

  it('keeps a child at the top level when its parent is in another section', () => {
    // Same-type is enforced between parent and child; same `liquidityClass`
    // is NOT, so a CURRENT child under a non-current parent is legal today
    // and the two land in different Balance Sheet sections. Nesting across
    // that boundary would move a figure out of the section it was
    // classified into.
    const lines = [line('child', '40.00')];

    const rolled = applyRollup(
      lines,
      index(account('child', 'parent-elsewhere'), account('parent-elsewhere')),
    );

    expect(rolled).toHaveLength(1);
    expect(rolled[0]!.depth).toBe(0);
    expect(rolled[0]!.rolledUpFigure.amount.toFixed(2)).toBe('40.00');
  });

  it('treats a derived line as a root', () => {
    // A loan-split portion or an unclosed-earnings line has no account at
    // all, so it can have neither a parent nor a child.
    const lines = [line(null, '5000.00'), line('a', '100.00')];

    const rolled = applyRollup(lines, index(account('a')));

    expect(rolled.map((l) => l.depth)).toEqual([0, 0]);
  });

  it('renders every line even if a cycle reached the database', () => {
    // The service refuses to create one, but this walk must not depend on
    // that: a hung request is a worse failure than a flat section, and a
    // section that silently dropped a balance would be worse than both.
    const lines = [line('a', '1.00'), line('b', '2.00')];

    const rolled = applyRollup(lines, index(account('a', 'b'), account('b', 'a')));

    expect(rolled).toHaveLength(2);
    expect(rolled.map((l) => l.accountId).sort()).toEqual(['a', 'b']);
    expect(
      sumFigures(
        rolled.map((l) => l.figure),
        false,
      ).amount.toFixed(2),
    ).toBe('3.00');
  });

  it('keeps roots in the order they arrived', () => {
    // Account code order, which is the order every other statement uses.
    // Sorting here would change the shape of a statement for every
    // business, including the flat ones.
    const lines = [line('c', '1.00'), line('a', '1.00'), line('b', '1.00')];

    const rolled = applyRollup(lines, index(account('a'), account('b'), account('c')));

    expect(rolled.map((l) => l.accountId)).toEqual(['c', 'a', 'b']);
  });

  it('returns nothing for nothing', () => {
    expect(applyRollup([], index())).toEqual([]);
  });
});

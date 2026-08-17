import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DATE_TOLERANCE_DAYS,
  runMatchingPass,
} from '../../../src/services/reconciliation-service/matching-engine.js';

/**
 * FR-04 — "Computes: ... reconciliation tolerance".
 *
 * `seed.ts` has stored `reconciliation_date_tolerance_days: 3` since Phase
 * 1B and nothing read it. `matching-engine.ts` hard-coded `const
 * DATE_TOLERANCE_DAYS = 3`, so the Policy row was decoration: editing it
 * changed nothing, which is worse than having no setting at all because a
 * settings screen would have promised behaviour the engine ignored.
 * `config/tax-policy.ts` cited this exact pair in its own file comment as
 * the reason it declined to store a tax rate in that table.
 *
 * These tests are about the tolerance only. The decision table itself —
 * which candidate count produces which verdict — is covered exhaustively in
 * `matching-engine.test.ts` and is untouched by this change.
 */

const JANUARY_10 = new Date('2026-01-10T00:00:00.000Z');

function statementLine(date: Date) {
  return { id: 's1', date, amount: new Prisma.Decimal('1000.00') };
}

function journalLine(date: Date) {
  return { id: 'j1', date, amount: new Prisma.Decimal('1000.00') };
}

function daysAfter(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

describe('the matching date tolerance is the founder’s setting, not a constant', () => {
  it('matches a bank line inside the tolerance it was given', () => {
    const decisions = runMatchingPass(
      [statementLine(daysAfter(JANUARY_10, 5))],
      [journalLine(JANUARY_10)],
      7,
    );

    expect(decisions[0]).toMatchObject({ type: 'MATCHED' });
  });

  it('flags the SAME pair as a wrong date under a tighter tolerance', () => {
    // The whole point. One pair of records, two settings, two verdicts —
    // which is what "editing the policy changes something" means.
    const decisions = runMatchingPass(
      [statementLine(daysAfter(JANUARY_10, 5))],
      [journalLine(JANUARY_10)],
      2,
    );

    expect(decisions[0]).toMatchObject({ type: 'WRONG_DATE' });
  });

  it('honours a tolerance of zero rather than treating it as unset', () => {
    // "Same calendar day or nothing" is a real choice for a business whose
    // money moves instantly. A default applied with `||` instead of `??`
    // would turn a deliberate zero back into three, and nobody would see
    // it — the statement would simply match more than the founder asked.
    const sameDay = runMatchingPass([statementLine(JANUARY_10)], [journalLine(JANUARY_10)], 0);
    const nextDay = runMatchingPass(
      [statementLine(daysAfter(JANUARY_10, 1))],
      [journalLine(JANUARY_10)],
      0,
    );

    expect(sameDay[0]).toMatchObject({ type: 'MATCHED' });
    expect(nextDay[0]).toMatchObject({ type: 'WRONG_DATE' });
  });

  it('falls back to three days when no caller states one', () => {
    // The default exists for unit tests of this decision table only —
    // `reconciliation.service.ts` always passes an explicit value read from
    // the Policy. It is asserted here so that it cannot quietly drift away
    // from the register's shipped default and give two different answers
    // depending on which caller ran.
    expect(DEFAULT_DATE_TOLERANCE_DAYS).toBe(3);

    const inside = runMatchingPass(
      [statementLine(daysAfter(JANUARY_10, 3))],
      [journalLine(JANUARY_10)],
    );
    const outside = runMatchingPass(
      [statementLine(daysAfter(JANUARY_10, 4))],
      [journalLine(JANUARY_10)],
    );

    expect(inside[0]).toMatchObject({ type: 'MATCHED' });
    expect(outside[0]).toMatchObject({ type: 'WRONG_DATE' });
  });
});

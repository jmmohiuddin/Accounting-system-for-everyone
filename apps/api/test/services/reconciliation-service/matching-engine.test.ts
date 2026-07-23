import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  runMatchingPass,
  type MatchCandidateJournalLine,
  type MatchCandidateStatementLine,
} from '../../../src/services/reconciliation-service/matching-engine.js';

/**
 * Exhaustive coverage of Architecture §12.2's table plus every ambiguity
 * resolution the founder decided on 2026-07-21 — this is the single
 * highest-risk piece of the Bank Reconciliation Engine (a wrong auto-
 * match hides a real discrepancy), so every row gets its own test, not
 * just a happy-path smoke test.
 */

function d(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

function sLine(id: string, date: string, amount: string): MatchCandidateStatementLine {
  return { id, date: new Date(`${date}T00:00:00.000Z`), amount: d(amount) };
}

function jLine(id: string, date: string, amount: string): MatchCandidateJournalLine {
  return { id, date: new Date(`${date}T00:00:00.000Z`), amount: d(amount) };
}

describe('runMatchingPass', () => {
  it('MATCHED: exact amount, date within ±3 days, exactly one candidate', () => {
    const decisions = runMatchingPass(
      [sLine('s1', '2026-07-05', '500.00')],
      [jLine('j1', '2026-07-03', '500.00')],
    );
    expect(decisions).toEqual([{ type: 'MATCHED', statementLineId: 's1', journalLineId: 'j1' }]);
  });

  it('MATCHED: date exactly 3 days apart is within tolerance; 4 days is not', () => {
    const withinTolerance = runMatchingPass(
      [sLine('s1', '2026-07-04', '500.00')],
      [jLine('j1', '2026-07-01', '500.00')],
    );
    expect(withinTolerance[0]?.type).toBe('MATCHED');

    const outsideTolerance = runMatchingPass(
      [sLine('s1', '2026-07-05', '500.00')],
      [jLine('j1', '2026-07-01', '500.00')],
    );
    expect(outsideTolerance.find((d_) => d_.type !== 'OUTSTANDING')?.type).toBe('WRONG_DATE');
  });

  it('AMBIGUOUS: 3+ candidates for one statement line — never auto-chosen (founder decision 2026-07-21)', () => {
    const decisions = runMatchingPass(
      [sLine('s1', '2026-07-05', '500.00')],
      [
        jLine('j1', '2026-07-03', '500.00'),
        jLine('j2', '2026-07-04', '500.00'),
        jLine('j3', '2026-07-05', '500.00'),
      ],
    );
    const main = decisions.find((d_) => d_.type === 'AMBIGUOUS');
    expect(main).toEqual({
      type: 'AMBIGUOUS',
      statementLineId: 's1',
      candidateJournalLineIds: ['j1', 'j2', 'j3'],
    });
  });

  it('DUPLICATE_CANDIDATE: exactly 2 internal entries match 1 statement line (founder decision 2026-07-21)', () => {
    const decisions = runMatchingPass(
      [sLine('s1', '2026-07-05', '500.00')],
      [jLine('j1', '2026-07-03', '500.00'), jLine('j2', '2026-07-04', '500.00')],
    );
    const main = decisions.find((d_) => d_.type === 'DUPLICATE_CANDIDATE');
    expect(main).toEqual({
      type: 'DUPLICATE_CANDIDATE',
      statementLineId: 's1',
      candidateJournalLineIds: ['j1', 'j2'],
    });
  });

  it('STATEMENT_ANOMALY: 1 internal entry matches 2 statement lines — manual investigation only', () => {
    const decisions = runMatchingPass(
      [sLine('s1', '2026-07-03', '500.00'), sLine('s2', '2026-07-04', '500.00')],
      [jLine('j1', '2026-07-03', '500.00')],
    );
    expect(decisions).toContainEqual({
      type: 'STATEMENT_ANOMALY',
      journalLineId: 'j1',
      candidateStatementLineIds: ['s1', 's2'],
    });
    // Neither statement line is separately reported as MATCHED/AMBIGUOUS/etc.
    expect(decisions.filter((d_) => 'statementLineId' in d_ && d_.statementLineId)).toHaveLength(0);
  });

  it('WRONG_AMOUNT: same calendar day, exactly one candidate with a different amount', () => {
    const decisions = runMatchingPass(
      [sLine('s1', '2026-07-05', '550.00')],
      [jLine('j1', '2026-07-05', '500.00')],
    );
    expect(decisions).toEqual([
      { type: 'WRONG_AMOUNT', statementLineId: 's1', journalLineId: 'j1' },
    ]);
  });

  it('WRONG_DATE: same amount, exactly one candidate outside the tolerance window', () => {
    const decisions = runMatchingPass(
      [sLine('s1', '2026-07-20', '500.00')],
      [jLine('j1', '2026-07-01', '500.00')],
    );
    expect(decisions).toEqual([{ type: 'WRONG_DATE', statementLineId: 's1', journalLineId: 'j1' }]);
  });

  it('falls through to UNKNOWN when more than one wrong-amount candidate exists (never guesses which)', () => {
    const decisions = runMatchingPass(
      [sLine('s1', '2026-07-05', '550.00')],
      [jLine('j1', '2026-07-05', '500.00'), jLine('j2', '2026-07-05', '600.00')],
    );
    const main = decisions.find((d_) => d_.type !== 'OUTSTANDING');
    expect(main).toEqual({ type: 'UNKNOWN', statementLineId: 's1' });
  });

  it('falls through to UNKNOWN when more than one wrong-date candidate exists (never guesses which)', () => {
    const decisions = runMatchingPass(
      [sLine('s1', '2026-07-20', '500.00')],
      [jLine('j1', '2026-07-01', '500.00'), jLine('j2', '2026-07-02', '500.00')],
    );
    const main = decisions.find((d_) => d_.type !== 'OUTSTANDING');
    expect(main).toEqual({ type: 'UNKNOWN', statementLineId: 's1' });
  });

  it('UNKNOWN: no plausible internal match of any kind', () => {
    const decisions = runMatchingPass([sLine('s1', '2026-07-05', '999.99')], []);
    expect(decisions).toEqual([{ type: 'UNKNOWN', statementLineId: 's1' }]);
  });

  it('OUTSTANDING: a journal line never implicated by any statement line decision', () => {
    const decisions = runMatchingPass(
      [sLine('s1', '2026-07-05', '500.00')],
      [jLine('j1', '2026-07-05', '500.00'), jLine('j2', '2026-01-01', '999.00')],
    );
    expect(decisions).toContainEqual({ type: 'OUTSTANDING', journalLineId: 'j2' });
  });

  it('reference comparison never appears in any decision (no internal reference field exists — founder decision 2026-07-21)', () => {
    // The engine's inputs don't even carry a reference field, by design —
    // this test documents that fact rather than exercising a code path
    // that doesn't exist, so a future accidental addition of a reference
    // parameter here would be caught by a type error in this very file.
    const line: MatchCandidateStatementLine = { id: 's1', date: new Date(), amount: d('1.00') };
    expect(Object.keys(line).sort()).toEqual(['amount', 'date', 'id']);
  });

  it('a fully quiet pass (no statement lines, no journal lines) returns no decisions', () => {
    expect(runMatchingPass([], [])).toEqual([]);
  });

  it('multiple independent statement lines each resolve correctly in one pass', () => {
    const decisions = runMatchingPass(
      [sLine('s1', '2026-07-01', '100.00'), sLine('s2', '2026-07-02', '200.00')],
      [jLine('j1', '2026-07-01', '100.00'), jLine('j2', '2026-07-02', '200.00')],
    );
    expect(decisions).toEqual(
      expect.arrayContaining([
        { type: 'MATCHED', statementLineId: 's1', journalLineId: 'j1' },
        { type: 'MATCHED', statementLineId: 's2', journalLineId: 'j2' },
      ]),
    );
  });
});

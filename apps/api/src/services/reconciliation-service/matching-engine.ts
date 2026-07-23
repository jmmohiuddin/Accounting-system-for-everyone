import type { Prisma } from '@prisma/client';

/**
 * Pure matching logic for Bank Reconciliation (Architecture §12.2),
 * exactly as resolved by the founder's decisions of 2026-07-21. No DB
 * access here — every input is plain data, every output is a plain
 * decision, so this can be (and is, in
 * test/services/reconciliation-service/matching-engine.test.ts)
 * exhaustively unit-tested against the Architecture's own table rows and
 * the founder's ambiguity resolutions, independent of the database.
 *
 * Sign convention: both `amount` fields are signed exactly like a Money
 * Account's own debit-positive balance convention (positive = inflow,
 * negative = outflow) — see schema.prisma's StatementLine comment.
 *
 * Reference comparison (founder decision 2026-07-21: compare against an
 * EXTERNAL bank reference, never N-FOS's own internal
 * JournalEntry.referenceNumber, and skip the comparison entirely when no
 * external reference exists): there is currently no field anywhere on
 * JournalEntry/JournalLine that stores an external reference, so this
 * comparison has no internal counterpart to run against today — per the
 * founder's own "if no external reference exists, skip comparison"
 * clause, it is always skipped in practice. Matching here runs on
 * amount + date signals only. If a future module adds an internal
 * external-reference field, this is the one place a reference check
 * would be added — deliberately not invented here ahead of that field
 * existing.
 */

const DATE_TOLERANCE_DAYS = 3;

export interface MatchCandidateJournalLine {
  id: string;
  /** The owning JournalEntry's entryDate. */
  date: Date;
  /** Signed net for this line (debit − credit). */
  amount: Prisma.Decimal;
}

export interface MatchCandidateStatementLine {
  id: string;
  date: Date;
  amount: Prisma.Decimal;
}

export type MatchDecision =
  | { type: 'MATCHED'; statementLineId: string; journalLineId: string }
  | { type: 'AMBIGUOUS'; statementLineId: string; candidateJournalLineIds: string[] }
  | {
      type: 'DUPLICATE_CANDIDATE';
      statementLineId: string;
      candidateJournalLineIds: [string, string];
    }
  | { type: 'STATEMENT_ANOMALY'; journalLineId: string; candidateStatementLineIds: string[] }
  | { type: 'WRONG_AMOUNT'; statementLineId: string; journalLineId: string }
  | { type: 'WRONG_DATE'; statementLineId: string; journalLineId: string }
  | { type: 'UNKNOWN'; statementLineId: string }
  | { type: 'OUTSTANDING'; journalLineId: string };

function daysBetween(a: Date, b: Date): number {
  return Math.abs(a.getTime() - b.getTime()) / 86_400_000;
}

function sameCalendarDay(a: Date, b: Date): boolean {
  return a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);
}

/**
 * Runs one full matching pass over a statement's lines against the
 * candidate journal lines already fetched for the same Money Account
 * (typically: not yet resolved by an earlier reconciliation, within a
 * date window the caller chose — this function has no opinion on that
 * window, it only classifies the candidates it's given).
 *
 * Order of decisions, chosen to be deterministic and never to invent a
 * confident answer where the Architecture's own table (plus the
 * founder's ambiguity resolutions) doesn't provide one:
 *
 *  1. STATEMENT_ANOMALY — a single journal line is the exact-tolerance
 *     candidate for MORE THAN ONE statement line ("one internal entry,
 *     two statement lines" — founder decision 2026-07-21: manual
 *     investigation only, no automatic action of any kind). Resolved
 *     first so those journal/statement lines are removed from
 *     consideration below — an anomaly is never also reported as
 *     something else.
 *  2. For every remaining statement line, by its own exact-tolerance
 *     candidate count:
 *       0 candidates → fall through to wrong-amount/wrong-date/unknown.
 *       1 candidate  → MATCHED (auto-confirmed).
 *       2 candidates → DUPLICATE_CANDIDATE (founder decision 2026-07-21:
 *                      "two internal entries → one statement line" is a
 *                      reversal CANDIDATE, never auto-reversed).
 *       3+ candidates → AMBIGUOUS (founder decision 2026-07-21: never
 *                       choose one automatically).
 *  3. Wrong-amount: exactly one journal line shares the statement line's
 *     calendar day but a different amount.
 *  4. Wrong-date: exactly one journal line shares the statement line's
 *     amount but falls outside the date tolerance.
 *     (More than one candidate for either of these is intentionally
 *     treated as UNKNOWN, not AMBIGUOUS — proposing a specific
 *     "corrected replacement" from an unclear pool would be exactly the
 *     kind of invented heuristic the founder's decisions prohibit;
 *     AMBIGUOUS is reserved for the exact-match row per decision 1's own
 *     wording.)
 *  5. UNKNOWN — no plausible match of any kind.
 *  6. OUTSTANDING — any journal line never implicated by any decision
 *     above (§12.2 row 6: carries forward to the next period).
 */
export function runMatchingPass(
  statementLines: MatchCandidateStatementLine[],
  journalLines: MatchCandidateJournalLine[],
): MatchDecision[] {
  const decisions: MatchDecision[] = [];

  const exactCandidatesByStatementLine = new Map<string, string[]>();
  for (const sLine of statementLines) {
    const candidates = journalLines.filter(
      (jLine) =>
        jLine.amount.equals(sLine.amount) &&
        daysBetween(jLine.date, sLine.date) <= DATE_TOLERANCE_DAYS,
    );
    exactCandidatesByStatementLine.set(
      sLine.id,
      candidates.map((c) => c.id),
    );
  }

  const claimantsByJournalLine = new Map<string, string[]>();
  for (const [statementLineId, journalLineIds] of exactCandidatesByStatementLine) {
    for (const jId of journalLineIds) {
      const list = claimantsByJournalLine.get(jId) ?? [];
      list.push(statementLineId);
      claimantsByJournalLine.set(jId, list);
    }
  }

  const anomalyJournalLineIds = new Set(
    [...claimantsByJournalLine.entries()]
      .filter(([, claimants]) => claimants.length > 1)
      .map(([id]) => id),
  );

  const handledStatementLineIds = new Set<string>();
  for (const jLineId of anomalyJournalLineIds) {
    const claimants = claimantsByJournalLine.get(jLineId)!;
    decisions.push({
      type: 'STATEMENT_ANOMALY',
      journalLineId: jLineId,
      candidateStatementLineIds: claimants,
    });
    for (const sId of claimants) handledStatementLineIds.add(sId);
  }

  for (const sLine of statementLines) {
    if (handledStatementLineIds.has(sLine.id)) continue;

    const candidates = (exactCandidatesByStatementLine.get(sLine.id) ?? []).filter(
      (jId) => !anomalyJournalLineIds.has(jId),
    );

    if (candidates.length === 1) {
      decisions.push({ type: 'MATCHED', statementLineId: sLine.id, journalLineId: candidates[0]! });
      continue;
    }
    if (candidates.length === 2) {
      decisions.push({
        type: 'DUPLICATE_CANDIDATE',
        statementLineId: sLine.id,
        candidateJournalLineIds: [candidates[0]!, candidates[1]!],
      });
      continue;
    }
    if (candidates.length > 2) {
      decisions.push({
        type: 'AMBIGUOUS',
        statementLineId: sLine.id,
        candidateJournalLineIds: candidates,
      });
      continue;
    }

    const sameDayDifferentAmount = journalLines.filter(
      (jLine) => sameCalendarDay(jLine.date, sLine.date) && !jLine.amount.equals(sLine.amount),
    );
    if (sameDayDifferentAmount.length === 1) {
      decisions.push({
        type: 'WRONG_AMOUNT',
        statementLineId: sLine.id,
        journalLineId: sameDayDifferentAmount[0]!.id,
      });
      continue;
    }

    const sameAmountDifferentDay = journalLines.filter(
      (jLine) =>
        jLine.amount.equals(sLine.amount) &&
        daysBetween(jLine.date, sLine.date) > DATE_TOLERANCE_DAYS,
    );
    if (sameAmountDifferentDay.length === 1) {
      decisions.push({
        type: 'WRONG_DATE',
        statementLineId: sLine.id,
        journalLineId: sameAmountDifferentDay[0]!.id,
      });
      continue;
    }

    decisions.push({ type: 'UNKNOWN', statementLineId: sLine.id });
  }

  const referencedJournalLineIds = new Set<string>();
  for (const decision of decisions) {
    if ('journalLineId' in decision && decision.journalLineId) {
      referencedJournalLineIds.add(decision.journalLineId);
    }
    if ('candidateJournalLineIds' in decision) {
      for (const id of decision.candidateJournalLineIds) referencedJournalLineIds.add(id);
    }
  }
  for (const jLine of journalLines) {
    if (!referencedJournalLineIds.has(jLine.id)) {
      decisions.push({ type: 'OUTSTANDING', journalLineId: jLine.id });
    }
  }

  return decisions;
}

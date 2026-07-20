import type { AuditEvent } from '@prisma/client';
import { AUDIT_CHAIN_GENESIS, computeAuditHash } from '../lib/audit-hash.js';
import type { CheckResult, VerificationReport } from './types.js';
import { summarize } from './types.js';

/**
 * Audit Trail Verification Engine (Architecture §22 AT-02, founder
 * decision 2026-07-20) — the audit-chain counterpart to
 * `ledger-verification.ts`'s Ledger Verification Engine, deliberately its
 * own module rather than folded into that one: AT-03 keeps the financial
 * trail and the behavioral trail separate but cross-referenced, and this
 * engine verifies a different guarantee (nothing in the BEHAVIORAL
 * history was altered, deleted, or has an unexplained hole) using
 * different inputs (the hash chain, not account balances).
 *
 * Three independent checks, matching founder decision 2026-07-20 exactly:
 *  1. Sequence continuity — no gaps, no duplicates, starts at 1.
 *  2. Previous-hash linkage — every row's `prevHash` matches the
 *     immediately preceding row's `hash` (or the genesis marker, for the
 *     very first row).
 *  3. Current-hash integrity — every row's stored `hash` matches a fresh
 *     recomputation from that row's own content.
 *
 * IMPORTANT correction to an earlier assumption (found while writing this
 * module's own tests, not guessed): a sequence gap does NOT mean "a
 * legitimate missed write." Because `sequence` is computed by reading the
 * chain's current tip INSIDE the same transaction as the insert
 * (AuditChainUnitOfWork), never a native Postgres SERIAL, a write that
 * fails, aborts, or is never attempted (a process crash, a dropped
 * best-effort event) simply never consumes a number — the next
 * successful write reads the same tip and reuses it. There is no
 * "burned" sequence value the way a real SEQUENCE object would leave
 * behind. Under normal operation this table can NEVER show a numeric
 * gap. A gap therefore means one of two things: a row was deleted (direct
 * tampering, most likely paired with re-chaining every row after it to
 * hide the deletion from prevHash/hash checks alone — which is exactly
 * why sequence continuity is checked independently, not folded into the
 * hash checks), or a bug in this system's own numbering logic. Both
 * warrant FAIL, same as a broken hash link — reported as a separate
 * finding only so the two symptom SHAPES stay distinguishable for
 * investigation, not because one is more serious than the other.
 *
 * What the audit chain genuinely CANNOT detect: an action whose subscriber
 * handler never ran at all (a crash between a financial commit and the
 * best-effort event-bus delivery — founder decision 2026-07-20: this must
 * never block or fail the financial write). That failure mode leaves NO
 * trace — no sequence number was ever computed for it — so it manifests
 * as "fewer total rows than a founder might expect," never as a gap this
 * engine can point to. This is an honest, inherent limit of any
 * best-effort-delivered log, not something either of these three checks
 * claims to cover.
 */

async function timed(fn: () => Omit<CheckResult, 'durationMs'>): Promise<CheckResult> {
  const start = performance.now();
  const result = fn();
  return { ...result, durationMs: performance.now() - start };
}

interface SequenceGap {
  afterSequence: string;
  expectedNext: string;
  foundNext: string;
}

interface ChainBreak {
  sequence: string;
  id: string;
}

function analyzeChain(events: AuditEvent[]): {
  sequenceGaps: SequenceGap[];
  prevHashBreaks: ChainBreak[];
  hashBreaks: ChainBreak[];
} {
  const sequenceGaps: SequenceGap[] = [];
  const prevHashBreaks: ChainBreak[] = [];
  const hashBreaks: ChainBreak[] = [];

  let expectedHash = AUDIT_CHAIN_GENESIS;
  let previousSequence: bigint | null = null;

  for (const event of events) {
    if (previousSequence !== null) {
      const expectedNext: bigint = previousSequence + 1n;
      if (event.sequence !== expectedNext) {
        sequenceGaps.push({
          afterSequence: previousSequence.toString(),
          expectedNext: expectedNext.toString(),
          foundNext: event.sequence.toString(),
        });
      }
    } else if (event.sequence !== 1n) {
      sequenceGaps.push({
        afterSequence: '(none — first row)',
        expectedNext: '1',
        foundNext: event.sequence.toString(),
      });
    }
    previousSequence = event.sequence;

    const storedPrevHash = event.prevHash ?? AUDIT_CHAIN_GENESIS;
    if (storedPrevHash !== expectedHash) {
      prevHashBreaks.push({ sequence: event.sequence.toString(), id: event.id });
    }

    const recomputedHash = computeAuditHash(
      {
        sequence: event.sequence.toString(),
        eventType: event.eventType,
        entityType: event.entityType,
        entityId: event.entityId,
        founderId: event.founderId,
        payload: event.payload,
        occurredAt: event.occurredAt.toISOString(),
      },
      storedPrevHash,
    );
    if (recomputedHash !== event.hash) {
      hashBreaks.push({ sequence: event.sequence.toString(), id: event.id });
    }

    // Chain the NEXT row's expectation off this row's own (stored, not
    // recomputed) hash — a hash-integrity break at row N should be
    // reported once, at row N, not cascade into a false prevHash break
    // at every subsequent row too.
    expectedHash = event.hash;
  }

  return { sequenceGaps, prevHashBreaks, hashBreaks };
}

async function checkSequenceContinuity(
  events: AuditEvent[],
  gaps: SequenceGap[],
): Promise<CheckResult> {
  return timed(() => {
    if (gaps.length > 0) {
      return {
        id: 'audit-sequence-continuity',
        name: 'Audit chain sequence has no gaps or duplicates',
        status: 'FAIL',
        message: `${gaps.length} sequence gap(s) found — sequence is computed from the chain's own tip inside each write's transaction, never a native SEQUENCE, so under normal operation this can never happen. A gap means a row was deleted or the numbering itself was tampered with.`,
        details: gaps,
      };
    }
    return {
      id: 'audit-sequence-continuity',
      name: 'Audit chain sequence has no gaps or duplicates',
      status: events.length === 0 ? 'WARNING' : 'PASS',
      message:
        events.length === 0
          ? 'The audit chain is empty — nothing written yet.'
          : `${events.length} row(s), sequence 1 through ${events[events.length - 1]?.sequence.toString()}, no gaps.`,
    };
  });
}

async function checkPrevHashLinkage(breaks: ChainBreak[]): Promise<CheckResult> {
  return timed(() => {
    if (breaks.length > 0) {
      return {
        id: 'audit-prev-hash-linkage',
        name: "Every row's prevHash matches the preceding row's hash",
        status: 'FAIL',
        message: `${breaks.length} row(s) have a prevHash that does not match the chain — this is what tampering (an altered, reordered, or deleted row) looks like.`,
        details: breaks,
      };
    }
    return {
      id: 'audit-prev-hash-linkage',
      name: "Every row's prevHash matches the preceding row's hash",
      status: 'PASS',
      message: 'The chain is unbroken — every row correctly references its predecessor.',
    };
  });
}

async function checkHashIntegrity(breaks: ChainBreak[]): Promise<CheckResult> {
  return timed(() => {
    if (breaks.length > 0) {
      return {
        id: 'audit-hash-integrity',
        name: "Every row's stored hash matches a fresh recomputation",
        status: 'FAIL',
        message: `${breaks.length} row(s) have a stored hash that does not match their own content — this row's data was altered after it was written.`,
        details: breaks,
      };
    }
    return {
      id: 'audit-hash-integrity',
      name: "Every row's stored hash matches a fresh recomputation",
      status: 'PASS',
      message: 'Every row is internally self-consistent.',
    };
  });
}

export async function runAuditTrailVerification(events: AuditEvent[]): Promise<VerificationReport> {
  const start = performance.now();
  const { sequenceGaps, prevHashBreaks, hashBreaks } = analyzeChain(events);

  const checks: CheckResult[] = await Promise.all([
    checkSequenceContinuity(events, sequenceGaps),
    checkPrevHashLinkage(prevHashBreaks),
    checkHashIntegrity(hashBreaks),
  ]);

  return summarize(checks, performance.now() - start);
}

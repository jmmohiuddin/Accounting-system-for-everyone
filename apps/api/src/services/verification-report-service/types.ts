import type { CheckStatus } from '../../verification/types.js';

export interface VerificationFinding {
  /** The engine's stable check id, so a client can link to more detail. */
  id: string;
  status: CheckStatus;
  /** What this check looks for, in the user's language — not the engine's
   * internal check name. */
  title: string;
  /** What the result MEANS for this business, and what to do about it.
   * Always present, including on a pass: a user who only ever sees prose
   * when something is broken learns to fear the page. */
  plainLanguage: string;
}

export interface UserVerificationReport {
  generatedAt: string;
  overallStatus: CheckStatus;
  /** The one-sentence answer to "are my books OK?" (FR-193). */
  headline: string;
  /** Expanded reassurance or instruction, depending on the verdict. */
  summary: string;
  passed: number;
  failed: number;
  warnings: number;
  findings: VerificationFinding[];
  /** What this report can and cannot tell you. Present on every run, not
   * only on failure — an integrity report that overstates its own reach is
   * worse than none, because it is believed. */
  limitations: string[];
}

/**
 * The user-facing Verification Report (FR-193).
 *
 * The Verification Engine has existed since Phase 1A and has only ever been
 * reachable from a CLI (`npm run verify:ledger`). FR-192 requires it to run
 * on a schedule and on demand; FR-193 requires a **user-visible report
 * stating in plain language that the books are internally consistent, and
 * exactly what failed if anything did**.
 *
 * This service is a PRESENTATION layer and nothing more. It re-words the
 * engine's findings and never re-derives, re-checks or second-guesses a
 * verdict — the engine is the authority (principle A4 keeps it independent
 * of production code for exactly that reason, and a second opinion computed
 * here would quietly undo that independence).
 */
export interface VerificationReportService {
  run(): Promise<UserVerificationReport>;
}

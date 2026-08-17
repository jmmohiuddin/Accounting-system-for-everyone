import { request } from '../http.js';

/**
 * The user-facing Verification Report (FR-192, FR-193).
 *
 * The Verification Engine has run since Phase 1A and has only ever been
 * reachable from a CLI (`npm run verify:ledger`). This is the first time a
 * user can ask "are my books OK?" and get an answer.
 *
 * Every string below is written by the backend and rendered verbatim. The
 * service is a presentation layer over the engine and never re-derives a
 * verdict; this SDK adds no opinion of its own on top of that, because a
 * second opinion computed in the browser would quietly undo the engine's
 * independence.
 *
 * Shapes are hand-kept against `apps/api/src/routes/verification.ts`, which
 * declares its response schema inline with Zod — there is no
 * `packages/shared` DTO to import. Reported upstream as an API gap.
 */

export type VerificationCheckStatus = 'PASS' | 'FAIL' | 'WARNING';

export interface VerificationFindingDto {
  /** The engine's stable check id. */
  id: string;
  status: VerificationCheckStatus;
  /** What this check looks for, in the reader's language. */
  title: string;
  /** What the result means for this business. Present on a pass too: a
   * reader who only ever sees prose when something is broken learns to
   * fear the page. */
  plainLanguage: string;
}

export interface VerificationReportDto {
  generatedAt: string;
  overallStatus: VerificationCheckStatus;
  /** The one-sentence answer to "are my books OK?" (FR-193). */
  headline: string;
  summary: string;
  passed: number;
  failed: number;
  warnings: number;
  findings: VerificationFindingDto[];
  /**
   * What these checks CANNOT tell you (AC-078, FR-63). Always present, and
   * rendered every time — including when everything passes. An integrity
   * report that overstates its own reach is worse than no report, because
   * it is believed.
   */
  limitations: string[];
}

export function getVerificationReport(): Promise<VerificationReportDto> {
  return request<VerificationReportDto>('/verification/report');
}

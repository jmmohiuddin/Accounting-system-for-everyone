/**
 * Financial Verification Framework — shared types.
 *
 * This is a permanent quality/verification layer around the existing
 * schema and triggers (Phase 1A), not a business feature. Nothing here
 * constructs journal entries for real founder use — see
 * docs/FINANCIAL-VERIFICATION.md for the full scope statement.
 */

export type CheckStatus = 'PASS' | 'FAIL' | 'WARNING';

export interface CheckResult {
  /** Stable machine-readable id, e.g. "orphan-journal-lines". */
  id: string;
  /** Human-readable name, e.g. "Every Journal Line belongs to a valid Journal Entry". */
  name: string;
  status: CheckStatus;
  /** One-line human summary — always present, even for PASS. */
  message: string;
  /** Optional structured detail (offending row ids, computed values, etc.). */
  details?: unknown;
  /** Wall-clock time the check itself took, for the audit report's performance section. */
  durationMs: number;
}

export interface VerificationReport {
  generatedAt: string;
  checks: CheckResult[];
  summary: {
    pass: number;
    fail: number;
    warning: number;
    /** FAIL if any check failed; WARNING if none failed but some warned; else PASS. */
    overallStatus: CheckStatus;
  };
  totalDurationMs: number;
}

export function summarize(checks: CheckResult[], totalDurationMs: number): VerificationReport {
  const pass = checks.filter((c) => c.status === 'PASS').length;
  const fail = checks.filter((c) => c.status === 'FAIL').length;
  const warning = checks.filter((c) => c.status === 'WARNING').length;
  const overallStatus: CheckStatus = fail > 0 ? 'FAIL' : warning > 0 ? 'WARNING' : 'PASS';

  return {
    generatedAt: new Date().toISOString(),
    checks,
    summary: { pass, fail, warning, overallStatus },
    totalDurationMs,
  };
}

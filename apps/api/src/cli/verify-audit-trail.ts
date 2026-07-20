/* eslint-disable no-console -- this is a CLI report; console output is its actual UI */
import { auditEventRepository } from '../repositories/audit-event-repository/audit-event.repository.js';
import { runAuditTrailVerification } from '../verification/audit-trail-verification.js';
import { disconnectPrisma } from '../lib/prisma.js';
import type { CheckResult } from '../verification/types.js';
import { STATUS_ICON } from './format.js';

/**
 * `npm run verify:audit-trail` — Audit Trail Hash Chain Verification
 * (Architecture §22 AT-02, founder decision 2026-07-20).
 *
 * Reads the ENTIRE `audit_events` table, ordered by sequence, and checks
 * sequence continuity, previous-hash linkage, and current-hash integrity
 * — see verification/audit-trail-verification.ts for why those are three
 * separate findings, never merged into one pass/fail.
 *
 * Same shape as `audit-db.ts`/`verify-ledger.ts`: exit code is non-zero
 * on FAIL — which includes a sequence gap, not just a broken hash link.
 * `sequence` is computed from the chain's own tip inside each write's
 * transaction, never a native SEQUENCE, so a dropped best-effort write
 * never consumes a number in the first place; a gap found here means a
 * row was deleted or the numbering was tampered with, not a benign miss.
 */

function printCheck(check: CheckResult): void {
  console.log(
    `  ${STATUS_ICON[check.status]} [${check.status}] ${check.name} (${check.durationMs.toFixed(1)}ms)`,
  );
  console.log(`      ${check.message}`);
  if (check.status !== 'PASS' && check.details !== undefined) {
    const detailLines = JSON.stringify(check.details, null, 2).split('\n');
    console.log(`      details: ${detailLines.join('\n      ')}`);
  }
}

async function main(): Promise<void> {
  console.log('N-FOS Audit Trail Hash Chain Verification');
  console.log('='.repeat(70));

  const events = await auditEventRepository.findAllOrderedBySequence();
  const report = await runAuditTrailVerification(events);
  for (const check of report.checks) printCheck(check);

  console.log('='.repeat(70));
  console.log(
    `Result: ${report.summary.overallStatus} — ${report.summary.pass} passed, ` +
      `${report.summary.warning} warning(s), ${report.summary.fail} failed`,
  );
  console.log(`Rows verified: ${events.length}`);
  console.log(`Generated at: ${report.generatedAt}`);
  console.log(`Total duration: ${report.totalDurationMs.toFixed(1)}ms`);

  if (report.summary.overallStatus === 'FAIL') {
    process.exitCode = 1;
  }
}

main()
  .catch((err: unknown) => {
    console.error('Audit Trail Verification crashed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });

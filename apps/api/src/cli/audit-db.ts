/* eslint-disable no-console -- this is a CLI report; console output is its actual UI */
import { disconnectPrisma, prisma } from '../lib/prisma.js';
import { runLedgerVerification } from '../verification/ledger-verification.js';
import { runAuditTrailVerification } from '../verification/audit-trail-verification.js';
import { auditEventRepository } from '../repositories/audit-event-repository/audit-event.repository.js';
import type { CheckResult } from '../verification/types.js';
import { STATUS_ICON } from './format.js';

/**
 * `npm run audit:db` — Database Integrity Audit.
 *
 * Runs every check in the Ledger Verification Engine (the same engine the
 * test suite verifies in test/verification/ledger-invariants.test.ts),
 * AND every check in the Audit Trail Verification Engine (Architecture
 * §22 AT-02), against the LIVE database, printed as one combined
 * PASS/FAIL/WARNING report. The two engines stay separate modules
 * (AT-03: the financial trail and the behavioral trail are separate but
 * cross-referenced) — this CLI just gives an operator one command that
 * covers both. `verify:ledger` (verify-ledger.ts) is the business-facing
 * Financial Health Report; `verify:audit-trail` (verify-audit-trail.ts)
 * is the audit chain's own dedicated, more detailed report.
 *
 * Exit code is non-zero only on FAIL, so this can gate CI or a pre-deploy
 * step. WARNING is informational and never blocks.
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
  console.log('N-FOS Database Integrity Audit');
  console.log('='.repeat(70));
  console.log('-- Ledger --');

  const ledgerReport = await runLedgerVerification(prisma);
  for (const check of ledgerReport.checks) printCheck(check);

  console.log();
  console.log('-- Audit Trail (Architecture §22) --');
  const auditEvents = await auditEventRepository.findAllOrderedBySequence();
  const auditReport = await runAuditTrailVerification(auditEvents);
  for (const check of auditReport.checks) printCheck(check);

  const overallStatus =
    ledgerReport.summary.overallStatus === 'FAIL' || auditReport.summary.overallStatus === 'FAIL'
      ? 'FAIL'
      : ledgerReport.summary.overallStatus === 'WARNING' ||
          auditReport.summary.overallStatus === 'WARNING'
        ? 'WARNING'
        : 'PASS';
  const pass = ledgerReport.summary.pass + auditReport.summary.pass;
  const warning = ledgerReport.summary.warning + auditReport.summary.warning;
  const fail = ledgerReport.summary.fail + auditReport.summary.fail;

  console.log('='.repeat(70));
  console.log(`Result: ${overallStatus} — ${pass} passed, ${warning} warning(s), ${fail} failed`);
  console.log(`Generated at: ${new Date().toISOString()}`);
  console.log(
    `Total duration: ${(ledgerReport.totalDurationMs + auditReport.totalDurationMs).toFixed(1)}ms`,
  );

  if (overallStatus === 'FAIL') {
    process.exitCode = 1;
  }
}

main()
  .catch((err: unknown) => {
    console.error('Database Integrity Audit crashed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });

/* eslint-disable no-console -- this is a CLI report; console output is its actual UI */
import { disconnectPrisma, prisma } from '../lib/prisma.js';
import { runLedgerVerification } from '../verification/ledger-verification.js';
import type { CheckResult } from '../verification/types.js';
import { STATUS_ICON } from './format.js';

/**
 * `npm run audit:db` — Database Integrity Audit.
 *
 * Runs every check in the Ledger Verification Engine (the same engine the
 * test suite verifies in test/verification/ledger-invariants.test.ts)
 * against the LIVE database and prints a PASS/FAIL/WARNING report,
 * check-by-check. This is the low-level, technical view; `verify:ledger`
 * (src/cli/verify-ledger.ts) is the business-facing Financial Health
 * Report built on the same engine.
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

  const report = await runLedgerVerification(prisma);
  for (const check of report.checks) printCheck(check);

  console.log('='.repeat(70));
  console.log(
    `Result: ${report.summary.overallStatus} — ${report.summary.pass} passed, ` +
      `${report.summary.warning} warning(s), ${report.summary.fail} failed`,
  );
  console.log(`Generated at: ${report.generatedAt}`);
  console.log(`Total duration: ${report.totalDurationMs.toFixed(1)}ms`);

  if (report.summary.overallStatus === 'FAIL') {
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

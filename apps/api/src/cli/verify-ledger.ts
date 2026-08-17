/* eslint-disable no-console -- this is a CLI report; console output is its actual UI */
import { computeFounderEquity, computeMoneyAccountBalance } from '../verification/balance-utils.js';
import { runLedgerVerification } from '../verification/ledger-verification.js';
import { disconnectPrisma, prisma } from '../lib/prisma.js';
import { STATUS_ICON } from './format.js';

/**
 * `npm run verify:ledger` — Financial Health Report.
 *
 * The business-facing counterpart to `audit:db`: readable sections
 * (Journal Entries, Journal Lines, Accounts, Money Accounts, Founder
 * Equity, Balance Status, Integrity Status) rather than a raw check list,
 * built on the same Ledger Verification Engine and balance-utils
 * cross-checked computations underneath.
 *
 * Exit code is non-zero only if the underlying verification's overall
 * status is FAIL.
 */

const BALANCE_CHECK_IDS = new Set([
  'journal-entries-balanced',
  'system-wide-debits-equal-credits',
  'money-account-balances-consistent',
  'founder-equity-consistent',
]);

function taka(amount: { toFixed: (n: number) => string }): string {
  return `৳${amount.toFixed(2)}`;
}

async function main(): Promise<void> {
  console.log('N-FOS Financial Health Report');
  console.log('='.repeat(70));
  console.log(`Generated: ${new Date().toISOString()}`);
  console.log();

  const [entryCount, lineCount, accountCount, moneyAccounts, founders] = await Promise.all([
    prisma.journalEntry.count(),
    prisma.journalLine.count(),
    prisma.account.count(),
    prisma.moneyAccount.findMany({ where: { archivedAt: null } }),
    prisma.founder.findMany({ orderBy: { name: 'asc' } }),
  ]);

  console.log('Journal Entries');
  console.log(`  Total: ${entryCount}`);
  if (entryCount > 0) {
    const rows = await prisma.$queryRaw<{ earliest: Date; latest: Date }[]>`
      SELECT MIN(entry_date) AS earliest, MAX(entry_date) AS latest FROM journal_entries
    `;
    const range = rows[0];
    if (range) {
      console.log(
        `  Date range: ${range.earliest.toISOString().slice(0, 10)} to ${range.latest.toISOString().slice(0, 10)}`,
      );
    }
  }
  console.log();

  console.log('Journal Lines');
  console.log(`  Total: ${lineCount}`);
  console.log();

  console.log('Chart of Accounts');
  console.log(`  Total: ${accountCount}`);
  console.log();

  console.log('Money Accounts');
  if (moneyAccounts.length === 0) {
    console.log('  None configured yet.');
  } else {
    for (const acc of moneyAccounts) {
      const balance = await computeMoneyAccountBalance(prisma, acc.id);
      const flag = balance.consistent
        ? ''
        : '  ⚠ INCONSISTENT — aggregate and raw SQL computation disagree';
      console.log(`  ${acc.name} (${acc.type}): ${taka(balance.value)}${flag}`);
    }
  }
  console.log();

  console.log('Founder Equity');
  for (const founder of founders) {
    const equity = await computeFounderEquity(prisma, founder.id);
    console.log(`  ${founder.name}`);
    console.log(`    Capital:       ${taka(equity.capital.value)}`);
    console.log(`    Profit Share:  ${taka(equity.profitShare.value)}`);
    console.log(`    Total Equity:  ${taka(equity.totalEquity)}`);
  }
  console.log();

  const report = await runLedgerVerification(prisma);

  console.log('Balance Status');
  for (const check of report.checks.filter((c) => BALANCE_CHECK_IDS.has(c.id))) {
    console.log(`  ${STATUS_ICON[check.status]} ${check.name}: ${check.status}`);
  }
  console.log();

  console.log('Integrity Status');
  for (const check of report.checks.filter((c) => !BALANCE_CHECK_IDS.has(c.id))) {
    console.log(`  ${STATUS_ICON[check.status]} ${check.name}: ${check.status}`);
  }
  console.log();

  console.log('='.repeat(70));
  console.log(`Overall: ${report.summary.overallStatus}`);

  if (report.summary.overallStatus === 'FAIL') {
    process.exitCode = 1;
  }
}

main()
  .catch((err: unknown) => {
    console.error('Financial Health Report crashed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });

/* eslint-disable no-console -- this is a CLI report; console output is its actual UI */
import { AccrualMigrationServiceImpl } from '../services/accrual-migration/accrual-migration.service.js';
import type { BackfillReport } from '../services/accrual-migration/types.js';
import { disconnectPrisma, prisma } from '../lib/prisma.js';
import { STATUS_ICON } from './format.js';

/**
 * `npm run accrual:backfill` — the Accrual Historical Backfill
 * (Document 3 §14.3, roadmap phases 3.5/3.6).
 *
 * The accrual posting rules shipped before this did, which on any database
 * with existing history left the product broken: `recordReceipt` rejects a
 * receipt against an invoice whose `journalEntryId` is null, and every
 * invoice and bill predating the conversion has exactly that. This is the
 * one-time conversion that ends it.
 *
 * ── --dry-run IS THE DEFAULT ────────────────────────────────────────────
 *
 * Running this with no arguments changes nothing. It performs the entire
 * migration inside a savepoint — real inserts, real triggers, real
 * reference numbers — measures all three validation gates against that
 * real state, prints exactly what would be posted, and rolls the savepoint
 * back. Committing takes an explicit `--commit`, and even then all three
 * gates must pass or the whole migration rolls back anyway.
 *
 * A dry run reports "would post"; a committed run reports "posted". The
 * difference is one flag and it is stated at the top and the bottom of the
 * report, because a conversion that someone believes ran but did not is
 * worse than one that obviously did not.
 */

interface CliOptions {
  commit: boolean;
  /** Cap on how many individual postings the report lists in full. A book
   * with four thousand invoices should print a summary, not four thousand
   * lines nobody reads. */
  listLimit: number;
}

function parseArgs(argv: string[]): CliOptions {
  const commit = argv.includes('--commit');
  if (commit && argv.includes('--dry-run')) {
    throw new Error('--commit and --dry-run contradict each other; pass one or neither.');
  }
  const limitArg = argv.find((arg) => arg.startsWith('--list='));
  return {
    commit,
    listLimit: limitArg ? Number.parseInt(limitArg.slice('--list='.length), 10) : 40,
  };
}

const POSTING_LABEL: Record<BackfillReport['postings'][number]['kind'], string> = {
  INVOICE_ISSUE: 'invoice issued    (Dr Accounts Receivable / Cr revenue)',
  BILL_RECORD: 'bill recorded     (Dr expense / Cr Accounts Payable)',
  RECEIPT_REPLACEMENT: 'receipt replaced  (Dr money / Cr Accounts Receivable)',
  RECEIPT_REVERSAL: 'receipt reversed  (undoes the cash-basis revenue)',
  PAYMENT_REVERSAL: 'payment reversed  (undoes the cash-basis expense)',
  PAYMENT_REPLACEMENT: 'payment replaced  (Dr Accounts Payable / Cr money)',
};

function printReport(report: BackfillReport, options: CliOptions): void {
  const verb = report.committed ? 'Posted' : 'Would post';

  console.log();
  console.log('Rows found');
  console.log(
    `  Invoices:  ${report.counts.invoicesScanned} total, ` +
      `${report.counts.invoicesConverted} to convert, ` +
      `${report.counts.invoicesAlreadyPosted} already posted`,
  );
  console.log(
    `  Bills:     ${report.counts.billsScanned} total, ` +
      `${report.counts.billsConverted} to convert, ` +
      `${report.counts.billsAlreadyPosted} already posted`,
  );
  console.log(
    `  Receipts:  ${report.counts.receiptsScanned} total, ` +
      `${report.counts.receiptsConverted} to convert, ` +
      `${report.counts.receiptsAlreadyAccrual} already settling Accounts Receivable, ` +
      `${report.counts.receiptsSkippedAlreadyReversed} skipped (already reversed)`,
  );
  console.log(
    `  Payments:  ${report.counts.paymentsScanned} total, ` +
      `${report.counts.paymentsConverted} to convert, ` +
      `${report.counts.paymentsAlreadyAccrual} already settling Accounts Payable, ` +
      `${report.counts.paymentsSkippedAlreadyReversed} skipped (already reversed)`,
  );
  console.log();

  console.log(`Entries (${verb.toLowerCase()}: ${report.counts.entriesPosted})`);
  if (report.postings.length === 0) {
    console.log('  None — nothing on this database predates the accrual conversion.');
  } else {
    for (const posting of report.postings.slice(0, options.listLimit)) {
      console.log(
        `  ${posting.entryDate}  ${posting.referenceNumber.padEnd(14)} ` +
          `${POSTING_LABEL[posting.kind].padEnd(52)} ${posting.subject.padEnd(20)} ${posting.amount}`,
      );
    }
    if (report.postings.length > options.listLimit) {
      console.log(
        `  ... and ${report.postings.length - options.listLimit} more ` +
          `(pass --list=${report.postings.length} to see all of them)`,
      );
    }
  }
  console.log();

  console.log('Validation gates (Document 3 §14.3 — all three must pass)');
  for (const gate of report.gates) {
    console.log(`  ${STATUS_ICON[gate.status]} ${gate.name}: ${gate.status}`);
    for (const figure of gate.figures) {
      console.log(`      ${figure}`);
    }
    for (const failure of gate.failures) {
      console.log(`      ✗ ${failure}`);
    }
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));

  console.log('N-FOS Accrual Historical Backfill');
  console.log('='.repeat(70));
  console.log(`Generated: ${new Date().toISOString()}`);
  console.log(
    `Mode:      ${options.commit ? 'COMMIT — this run will write to the database' : 'DRY RUN (default) — nothing will be written; pass --commit to apply'}`,
  );
  console.log();

  // The step numbers are printed here rather than inside the service: the
  // service reports WHAT it is doing, the CLI owns how a report looks.
  const TOTAL_STEPS = 7;
  let stepNumber = 0;
  const service = new AccrualMigrationServiceImpl(prisma);
  const report = await service.runBackfill({
    commit: options.commit,
    onStep: (message) => {
      stepNumber += 1;
      console.log(`[${stepNumber}/${TOTAL_STEPS}] ${message}...`);
    },
  });

  printReport(report, options);

  console.log();
  console.log('='.repeat(70));
  console.log(`Batch id: ${report.batchId}`);
  console.log(
    '  Every entry above carries sourceType=ACCRUAL_MIGRATION and this id as its sourceId,',
  );
  console.log('  so the whole conversion is identifiable, auditable and reversible as a unit.');
  console.log();
  console.log(`Overall: ${report.status}`);

  if (report.status === 'FAIL') {
    console.log(
      'A gate failed, so NOTHING was written — the whole migration rolled back. ' +
        'Fix the finding above and run again.',
    );
    process.exitCode = 1;
    return;
  }
  if (report.committed) {
    console.log('Committed. The books are now on an accrual basis.');
  } else if (report.counts.entriesPosted === 0) {
    console.log('Nothing to convert on this database. Re-run with --commit is unnecessary.');
  } else {
    console.log(
      'Dry run only — the database is unchanged. Re-run with --commit to apply exactly this.',
    );
  }
}

main()
  .catch((err: unknown) => {
    console.error();
    console.error('='.repeat(70));
    console.error('Overall: FAIL — the migration crashed and nothing was written.');
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });

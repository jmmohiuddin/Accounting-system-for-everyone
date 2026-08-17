/* eslint-disable no-console -- this is a CLI report; console output is its actual UI */
import { depreciationService } from '../services/depreciation-service/depreciation.service.js';
import { disconnectPrisma } from '../lib/prisma.js';

/**
 * `npm run depreciation:post` — post every depreciation and amortization
 * period that has ended and not yet posted (FR-114).
 *
 * ══════════════════════════════════════════════════════════════════════
 * WHY THIS IS A CLI AND NOT A SCHEDULER
 * ══════════════════════════════════════════════════════════════════════
 *
 * The TRD calls "no scheduler anywhere" a hard blocker for FR-114. It is
 * not one, and adding BullMQ and Redis to clear it would have been new
 * infrastructure bought to solve a problem this codebase already solved
 * three times.
 *
 * `verify-ledger.ts`, `check-alerts.ts` and `backup-create.ts` are all
 * scheduled work, and all three are CLIs invoked by system cron. Monthly
 * depreciation is the same shape: a command with database access, run on a
 * timer by something outside the process. `check-alerts.ts` says the
 * reasoning out loud — "nothing here runs on a timer; something else has
 * to call it" — and the shape of that command is what makes adding a real
 * scheduler later a one-line change rather than a rewrite.
 *
 * It is a CLI rather than only an endpoint for the same practical reason
 * `check-alerts.ts` is: `POST /depreciation/post` needs a founder token,
 * and a scheduled job holding a founder's credentials in order to
 * depreciate a laptop is a worse arrangement than a command with the
 * database access the job already needs. The endpoint exists too, for the
 * founder who wants to run it by hand and watch (FR-114's
 * review-before-post).
 *
 * ══════════════════════════════════════════════════════════════════════
 * IDEMPOTENCY IS A PROPERTY OF THE DATA, NOT OF THIS FILE (TR-JOB-01)
 * ══════════════════════════════════════════════════════════════════════
 *
 * A cron entry that fires twice is ordinary. So is a retry after a network
 * blip, a second operator running this while the first one's run is still
 * going, and a machine whose clock steps backwards over a DST boundary.
 * None of those is a bug to be prevented; all of them are conditions this
 * command must be SAFE under.
 *
 * So nothing here tracks whether it has run. There is no lock file, no
 * "last run" timestamp, no advisory lock. Running this command twice in a
 * row posts nothing the second time, because:
 *
 *   1. The query only ever returns schedule rows whose status is
 *      SCHEDULED. A row that posted is no longer a candidate — the second
 *      run has nothing to do rather than doing it again.
 *   2. Linking a row to its entry is conditional on that row still being
 *      SCHEDULED, and reports whether it matched. Check and write are one
 *      statement, so two runs that both passed (1) cannot both win (2) —
 *      and the loser's just-posted entry is rolled back out with it,
 *      because the post and the link share one transaction.
 *   3. `depreciation_schedules_journal_entry_id_key` is a UNIQUE index. With
 *      every line of application code above deleted, one schedule row still
 *      could not name two journal entries.
 *
 * Each layer holds alone. That is the point: an idempotency argument that
 * depends on the runner is an argument that stops being true the day
 * somebody adds a second runner.
 *
 * ══════════════════════════════════════════════════════════════════════
 * EXIT CODES, AND WHY THERE ARE THREE
 * ══════════════════════════════════════════════════════════════════════
 *
 *   0  every period that was due posted, or there was nothing due.
 *   1  at least one period could not post. The commonest real cause is a
 *      LOCKED fiscal period: the row is dated inside a month that has been
 *      closed and Trigger 10 refused it — a correct refusal and a real
 *      problem, because that asset is now behind and will stay behind.
 *   2  the run itself failed. Nothing was posted, or an unknown amount was.
 *
 * 2 is a separate code for exactly the reason `check-alerts.ts` gives for
 * its own: a 1 says some depreciation did not post and names which. A 2
 * says the thing that posts depreciation did not work, so a 0 from this
 * command tomorrow would prove nothing about today. An operator responds
 * to those differently, and one non-zero code would have made them
 * indistinguishable in the log where the difference matters.
 *
 * A period that depreciates NOTHING is not a failure and does not affect
 * the exit code. It is reported, because a run that quietly did nothing
 * must not look, in a log, like a run that had nothing to do.
 */

const EXIT_SOME_PERIODS_FAILED = 1;
const EXIT_RUN_FAILED = 2;

/** Optional `--on-or-before=YYYY-MM-DD`, so a backlog can be replayed one
 * month at a time rather than all at once — which matters when the months
 * in between are being closed as you go. */
function parseCutoff(): Date {
  const flag = process.argv.find((arg) => arg.startsWith('--on-or-before='));
  if (!flag) return new Date();

  const value = flag.slice('--on-or-before='.length);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`--on-or-before expects YYYY-MM-DD, got "${value}"`);
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`--on-or-before is not a real date: "${value}"`);
  }
  return parsed;
}

function money(value: { toFixed(dp: number): string }): string {
  return value.toFixed(2);
}

function day(value: Date): string {
  return value.toISOString().slice(0, 10);
}

async function main(): Promise<void> {
  const onOrBefore = parseCutoff();

  console.log('N-FOS Depreciation Posting');
  console.log('='.repeat(70));
  console.log(`Ran: ${new Date().toISOString()}`);
  console.log(`Posting every period that ended on or before: ${day(onOrBefore)}`);
  console.log();

  const result = await depreciationService.postDuePeriods({ onOrBefore });

  for (const period of result.posted) {
    console.log(
      `  ✓ POSTED   ${period.assetNumber} ${period.assetName} — period ${period.periodNumber} ` +
        `(ended ${day(period.periodEnd)}): ${money(period.amount)}`,
    );
    console.log(`             Entry ${period.referenceNumber}`);
    if (period.completedAsset) {
      console.log(
        '             This was its LAST period. The asset is now fully depreciated and will never post again.',
      );
    }
  }

  for (const period of result.skipped) {
    console.log(
      `  ~ NOTHING  ${period.assetName} — period ${period.periodNumber} ` +
        `(ended ${day(period.periodEnd)})`,
    );
    console.log(`             ${period.reason}`);
  }

  for (const period of result.failed) {
    console.log(
      `  ✗ FAILED   ${period.assetName} — period ${period.periodNumber} ` +
        `(ended ${day(period.periodEnd)})`,
    );
    console.log(`             ${period.message}`);
  }

  if (result.posted.length === 0 && result.skipped.length === 0 && result.failed.length === 0) {
    console.log('  Nothing was due. Every period that has ended has already posted.');
  }

  console.log();
  console.log('='.repeat(70));
  console.log(
    `Posted ${result.posted.length}, nothing-to-post ${result.skipped.length}, ` +
      `failed ${result.failed.length}, still due ${result.remaining}`,
  );

  if (result.failed.length > 0) {
    console.log('Overall: INCOMPLETE — the periods above are still outstanding.');
    process.exitCode = EXIT_SOME_PERIODS_FAILED;
    return;
  }
  console.log('Overall: COMPLETE');
}

main()
  .catch((err: unknown) => {
    // Deliberately loud and deliberately its own exit code. Reaching here
    // means the run itself broke rather than one period failing — a silent
    // 0 in that situation is the failure this whole command exists to
    // prevent, reproduced one level up.
    console.error('Depreciation posting crashed — an unknown amount was posted:', err);
    process.exitCode = EXIT_RUN_FAILED;
  })
  .finally(async () => {
    await disconnectPrisma();
  });

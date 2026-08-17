/* eslint-disable no-console -- this is a CLI report; console output is its actual UI */
import { alertingService } from '../services/alerting-service/alerting.service.js';
import type { Alert } from '../services/alerting-service/types.js';
import { disconnectPrisma } from '../lib/prisma.js';

/**
 * `npm run alerts:check` — run the integrity check and tell somebody.
 *
 * ── What this is FOR, and how it differs from `verify:ledger` ───────────
 *
 * `verify:ledger` answers "are the books sound" and prints the answer. It
 * is a report, and it is read by whoever is looking at the terminal or the
 * workflow run. This command answers the same question and then does the
 * thing a report cannot: it writes a durable, acknowledgeable record and
 * publishes an event, so the answer reaches somebody who is not looking.
 *
 * It exists as a CLI rather than only as an endpoint for one practical
 * reason: `POST /alerts/verification/check` needs a founder token, and a
 * scheduled job holding a founder's credentials in order to notice that
 * the books are broken is a worse arrangement than a command with database
 * access, which the job already needs anyway.
 *
 * ── This is not a scheduler ─────────────────────────────────────────────
 *
 * Nothing here runs on a timer. Something else has to call it — a cron
 * entry, a nightly workflow step, a person. Adding a scheduler to this
 * codebase was explicitly out of scope, and the shape of this command is
 * what makes adding one later a one-line change rather than a rewrite.
 *
 * ── Exit codes, and why there are three ────────────────────────────────
 *
 *   0  the books are sound. Any alert still standing was closed.
 *   1  the books are NOT sound. The failure was raised, or was already
 *      known and deliberately not raised again.
 *   2  the check could not be reconciled against the alert log at all.
 *
 * 2 is a separate code on purpose, and it is the more urgent of the two
 * failures. A 1 says something is wrong with the books. A 2 says the thing
 * that is supposed to tell you when something is wrong did not work — so a
 * 0 from this command tomorrow would prove nothing. An operator responds
 * to those differently, and a single non-zero code would have made them
 * indistinguishable in exactly the log where the difference matters.
 */

const EXIT_BOOKS_UNSOUND = 1;
const EXIT_ALERTING_BROKEN = 2;

function describe(alert: Alert): string {
  const seen =
    alert.status === 'ACKNOWLEDGED'
      ? ` — seen ${alert.acknowledgedAt?.toISOString() ?? 'at an unrecorded time'}`
      : '';
  return `${alert.title} [${alert.id}]${seen}`;
}

async function main(): Promise<void> {
  console.log('N-FOS Alert Check');
  console.log('='.repeat(70));
  console.log(`Ran: ${new Date().toISOString()}`);
  console.log();

  const outcome = await alertingService.checkVerification();

  for (const alert of outcome.resolved) {
    console.log(`  ~ CLOSED   ${describe(alert)}`);
    console.log('             The failure this described is gone.');
  }

  if (outcome.booksAreSound) {
    console.log('  ✓ Your books are internally consistent. Nothing was raised.');
    if (outcome.resolved.length > 0) {
      console.log(
        `    ${outcome.resolved.length} alert(s) closed above — a failure that comes back later will raise a new one.`,
      );
    }
    console.log();
    console.log('='.repeat(70));
    console.log('Overall: SOUND');
    return;
  }

  if (outcome.raised) {
    console.log(`  ✗ RAISED   ${describe(outcome.raised)}`);
    console.log(`             ${outcome.raised.body}`);
    console.log(`             Checks that failed: ${outcome.raised.failedCheckIds.join(', ')}`);
  } else if (outcome.alreadyKnown) {
    // The anti-wallpaper rule, reported rather than hidden. A run that
    // stayed silent because it had already spoken must not look, in a log,
    // like a run that found nothing wrong.
    console.log(`  ! ALREADY KNOWN   ${describe(outcome.alreadyKnown)}`);
    console.log(
      `             Raised ${outcome.alreadyKnown.raisedAt.toISOString()} and not raised again.`,
    );
    console.log(
      outcome.alreadyKnown.status === 'ACKNOWLEDGED'
        ? '             Somebody has seen it. It will stay quiet until this check passes and fails again.'
        : '             Nobody has said they have seen it yet.',
    );
  }

  console.log();
  console.log('='.repeat(70));
  console.log('Overall: NOT SOUND');
  process.exitCode = EXIT_BOOKS_UNSOUND;
}

main()
  .catch((err: unknown) => {
    // Deliberately loud and deliberately its own exit code. Reaching here
    // means the books were never checked, or were checked and nobody could
    // be told — and a silent 0 in that situation is the failure this whole
    // module exists to prevent, reproduced one level up.
    console.error('Alert check crashed — nothing was raised and nothing was closed:', err);
    process.exitCode = EXIT_ALERTING_BROKEN;
  })
  .finally(async () => {
    await disconnectPrisma();
  });

import { Link } from 'react-router-dom';
import type { TimelineEntryDto } from '@nfos/shared';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import { Button } from '@/components/ui/button.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { CreateOfficeExpenseDialog } from '@/components/office-expenses/create-office-expense-dialog.js';
import { AddMoneyDialog } from '@/components/money-deposits/add-money-dialog.js';
import { useMoneyDeposits, useOfficeExpenses } from '@/query';
import { resolveRepeatSource } from './repeat-source.js';

/**
 * "Repeat a recent action" (FR-35).
 *
 * ══════════════════════════════════════════════════════════════════════
 *  It opens a form. It never records anything.
 * ══════════════════════════════════════════════════════════════════════
 *
 * A recorded entry is permanent (AC-063), and the only way to undo one is
 * a dated correction that both entries then carry forever (AC-064). A
 * repeat that recorded on the tap would turn one mis-tap on a phone into a
 * permanent fact in the founder's history *plus* a permanent correction
 * beside it, and the founder would have to be taught what a correction is
 * in order to clear up a button they never meant to press.
 *
 * So this hands the founder the SAME create form the register itself uses,
 * with every field already filled in from the original. Confirming is one
 * press; changing this month's figure first is one edit. Neither is a new
 * screen to learn.
 *
 * ── Why it reuses the real forms rather than copying them ───────────────
 *
 * The Office Expense and Add Money dialogs already know their validation,
 * their proof upload, their error copy and what they invalidate on
 * success. A second pair of forms living here would drift from those
 * within a release, and a repeat that validated differently from the
 * original form is a repeat that records something the original could not.
 * Both take an `initialValues` prop; this component's whole job is to work
 * out what to put in it.
 *
 * ── Why the dialog is mounted only once it is asked for ─────────────────
 *
 * It reads two registers to find the row behind an entry. Mounting it
 * alongside every Timeline row would make the Timeline fetch both registers
 * on load for a control most visits never touch, so the caller renders this
 * only after the founder presses Repeat.
 */
export function RepeatEntryDialog({
  entry,
  onOpenChange,
}: {
  entry: TimelineEntryDto;
  onOpenChange: (open: boolean) => void;
}) {
  // Archived rows included: archiving retires a row from the register's
  // list, it does not mean the founder will not spend that money again next
  // month — and a repeat that silently found nothing would be the harder
  // failure to explain.
  const expenses = useOfficeExpenses({ includeArchived: true });
  const deposits = useMoneyDeposits({ includeArchived: true });

  const isLoading = expenses.isLoading || deposits.isLoading;
  const isError = expenses.isError || deposits.isError;
  const source =
    isLoading || isError ? null : resolveRepeatSource(entry, expenses.data, deposits.data);

  if (source?.kind === 'office-expense') {
    return (
      <CreateOfficeExpenseDialog open onOpenChange={onOpenChange} initialValues={source.values} />
    );
  }

  if (source?.kind === 'money-deposit') {
    return <AddMoneyDialog open onOpenChange={onOpenChange} initialValues={source.values} />;
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Do this again</DialogTitle>
          <DialogDescription>{entry.description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2 text-sm">
          {isLoading && (
            <div className="space-y-2" role="status" aria-label="Finding the original">
              <Skeleton className="h-4 w-56" />
              <Skeleton className="h-4 w-40" />
            </div>
          )}

          {isError && (
            <p className="text-muted-foreground">
              We could not read your records just now, so there is nothing to fill in from. Nothing
              has been recorded — try again in a moment.
            </p>
          )}

          {!isLoading && !isError && (
            // Said plainly, with the reason. "This cannot be repeated" on
            // its own reads as a fault; the founder is owed the sentence
            // that explains why the button was offered and then declined.
            <p className="text-muted-foreground">
              This one was not recorded through a form we can open again for you — it came from
              somewhere with its own screen and its own details. Open it below to see what it was,
              then record the new one from the screen that owns it.
            </p>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          {!isLoading && (
            <Button asChild>
              <Link to={`/journal/${entry.id}`} onClick={() => onOpenChange(false)}>
                See what we recorded
              </Link>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

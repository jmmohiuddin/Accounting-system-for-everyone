import type { AccountSummaryDto } from '@nfos/shared';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Button } from '@/components/ui/button.js';
import { ApiError } from '@/api';
import { useArchiveAccount, useUnarchiveAccount } from '@/query';
import { useNotify } from '@/providers';

/**
 * Retire an account, or bring one back (FR-12, AC-065).
 *
 * ── Why this is not `ConfirmDialog` ────────────────────────────────────
 *
 * `ConfirmDialog` takes a `description: string`, which is the right shape
 * for a confirmation whose answer is yes or no. This one has a third
 * outcome that matters more than either: the service refuses, and the
 * refusal is the most useful thing on the screen.
 *
 * There are three refusals and each hands the user their next move:
 *
 * 1. The account holds a semantic role the engine posts to. `resolveAccount`
 *    excludes archived accounts, so retiring one does not hide it — it
 *    breaks every posting path that resolves that role, and the failure
 *    surfaces later, somewhere else, as an opaque "role not bound".
 * 2. It still carries a balance, **and the refusal states the balance**
 *    (FR-12), because clearing it is the next step and the user needs the
 *    figure to clear.
 * 3. It still has active subaccounts, counted, because they would be
 *    orphaned on every rolled-up report.
 *
 * So the refusal is rendered whole, in the service's own words, in an
 * `Alert` with `role="alert"` — announced when it arrives (A-07) and
 * readable afterwards, which a toast would not be (§11.2). Paraphrasing it
 * here would mean re-deriving a rule this client does not hold, and
 * flattening all three into "couldn't retire that" would leave the user
 * with a dead end.
 */
export interface AccountRetirementDialogProps {
  account: AccountSummaryDto;
  /** Which way round. `retire` is the one that can be refused. */
  intent: 'retire' | 'restore';
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AccountRetirementDialog({
  account,
  intent,
  open,
  onOpenChange,
}: AccountRetirementDialogProps) {
  const archiveMutation = useArchiveAccount();
  const unarchiveMutation = useUnarchiveAccount();
  const mutation = intent === 'retire' ? archiveMutation : unarchiveMutation;
  const notify = useNotify();

  function handleConfirm() {
    mutation.mutate(account.id, {
      onSuccess: () => {
        notify.notifySuccess(
          intent === 'retire' ? 'Account retired' : 'Account back in use',
          intent === 'retire'
            ? `${account.code} ${account.name} is no longer offered when recording something. Every entry already against it is untouched.`
            : `${account.code} ${account.name} can be recorded against again.`,
        );
        mutation.reset();
        onOpenChange(false);
      },
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) mutation.reset();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {intent === 'retire'
              ? `Retire ${account.code} ${account.name}?`
              : `Bring ${account.code} ${account.name} back?`}
          </DialogTitle>
          <DialogDescription>
            {intent === 'retire'
              ? 'It stops being offered when recording something. Nothing is deleted — every entry already posted against it keeps it, and the account still reads normally in history. You can bring it back at any time.'
              : 'It becomes available again when recording something. Nothing about its history changes.'}
          </DialogDescription>
        </DialogHeader>

        {mutation.isError && (
          <Alert variant="destructive">
            <AlertTitle>
              {intent === 'retire' ? "This account can't be retired yet" : "Couldn't do that"}
            </AlertTitle>
            <AlertDescription>
              {mutation.error instanceof ApiError
                ? mutation.error.message
                : 'Something went wrong and nothing was changed.'}
            </AlertDescription>
          </Alert>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant={intent === 'retire' ? 'destructive' : 'default'}
            onClick={handleConfirm}
            loading={mutation.isPending}
          >
            {intent === 'retire' ? 'Retire account' : 'Bring it back'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

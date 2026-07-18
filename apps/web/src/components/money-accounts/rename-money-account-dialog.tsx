import { useEffect, useState, type FormEvent } from 'react';
import type { MoneyAccountDto } from '@nfos/shared';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { useRenameMoneyAccount } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

export interface RenameMoneyAccountDialogProps {
  account: MoneyAccountDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Metadata-only -- id, type, balance, and history never change (backend
 * PATCH /money-accounts/:id, name only). */
export function RenameMoneyAccountDialog({
  account,
  open,
  onOpenChange,
}: RenameMoneyAccountDialogProps) {
  const [name, setName] = useState(account.name);
  const mutation = useRenameMoneyAccount();
  const notify = useNotify();

  useEffect(() => {
    if (open) setName(account.name);
  }, [open, account.name]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      { id: account.id, name },
      {
        onSuccess: (renamed) => {
          notify.notifySuccess('Renamed', `Now called "${renamed.name}".`);
          mutation.reset();
          onOpenChange(false);
        },
      },
    );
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
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Rename Money Account</DialogTitle>
            <DialogDescription>
              Only the name changes — the account keeps its identity, balance, and full history.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="rename-account-name">Name</Label>
              <Input
                id="rename-account-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={200}
                required
              />
            </div>
            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't rename this account</AlertTitle>
                <AlertDescription>
                  {mutation.error instanceof ApiError
                    ? mutation.error.message
                    : 'Something went wrong.'}
                </AlertDescription>
              </Alert>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

import { useState, type FormEvent } from 'react';
import type { MoneyAccountType } from '@nfos/shared';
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
import { Select } from '@/components/ui/select.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { useCreateMoneyAccount } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';
import { MONEY_ACCOUNT_TYPE_LABEL, MONEY_ACCOUNT_TYPES } from '@/lib/money-account-type.js';

export interface CreateMoneyAccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Every field here is collected, not validated -- the backend's own
 * `CreateMoneyAccountSchema` (name required, 1-200 chars) is the only
 * authority; a rejected create renders its exact message below. */
export function CreateMoneyAccountDialog({ open, onOpenChange }: CreateMoneyAccountDialogProps) {
  const [type, setType] = useState<MoneyAccountType>('BANK');
  const [name, setName] = useState('');
  const mutation = useCreateMoneyAccount();
  const notify = useNotify();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      { type, name },
      {
        onSuccess: (account) => {
          notify.notifySuccess('Money Account created', `${account.name} is ready to use.`);
          setName('');
          setType('BANK');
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
            <DialogTitle>New Money Account</DialogTitle>
            <DialogDescription>
              A bank account, mobile wallet, or cash location the company actually holds money in.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="new-account-type">Type</Label>
              <Select
                id="new-account-type"
                value={type}
                onChange={(e) => setType(e.target.value as MoneyAccountType)}
                required
              >
                {MONEY_ACCOUNT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {MONEY_ACCOUNT_TYPE_LABEL[t]}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-account-name">Name</Label>
              <Input
                id="new-account-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Brac Bank — Business"
                maxLength={200}
                required
              />
            </div>
            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't create this account</AlertTitle>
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
              {mutation.isPending ? 'Creating…' : 'Create Account'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

import { useState, type FormEvent } from 'react';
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
import { MoneyAccountSelect } from '@/components/journal/money-account-select.js';
import { useMarkRenewed } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

export interface MarkRenewedDialogProps {
  subscriptionId: string;
  subscriptionName: string;
  registeredAmount: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Atomic on the backend (founder decision 2026-07-30): this one action
 * posts the renewal's journal entry, creates its renewal-history row, and
 * advances nextRenewalDate together, or none of it happens. Amount and
 * Money Location both default to the subscription's own registered values
 * but can be overridden per renewal (e.g. a price increase) — leaving
 * either blank uses the registered value. Unlike registration, this is a
 * real outflow: the Two-Check Rule (BR-19) can reject it if the Money
 * Location doesn't currently hold enough. */
export function MarkRenewedDialog({
  subscriptionId,
  subscriptionName,
  registeredAmount,
  open,
  onOpenChange,
}: MarkRenewedDialogProps) {
  const [amount, setAmount] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const mutation = useMarkRenewed(subscriptionId);
  const notify = useNotify();

  function reset() {
    setAmount('');
    setMoneyAccountId('');
    setEntryDate('');
    mutation.reset();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      {
        amount: amount || undefined,
        moneyAccountId: moneyAccountId || undefined,
        entryDate: entryDate || undefined,
      },
      {
        onSuccess: () => {
          notify.notifySuccess('Renewal recorded', `${subscriptionName} is now renewed.`);
          reset();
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
        if (!next) reset();
      }}
    >
      <DialogContent>
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Mark {subscriptionName} as Renewed</DialogTitle>
            <DialogDescription>
              Registered amount {registeredAmount}. Posts a real journal entry immediately and may
              be rejected if the Money Location doesn't hold enough (BR-19).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="renew-amount">Amount</Label>
              <Input
                id="renew-amount"
                inputMode="decimal"
                pattern={AMOUNT_PATTERN}
                placeholder={registeredAmount}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Leave blank to use the registered amount.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="renew-money-account">Paid from</Label>
              <MoneyAccountSelect
                id="renew-money-account"
                value={moneyAccountId}
                onChange={setMoneyAccountId}
                allowEmpty
                placeholder="Use the registered Money Location"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="renew-date">Date</Label>
              <Input
                id="renew-date"
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">Leave blank to use today.</p>
            </div>
            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't record this renewal</AlertTitle>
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
              {mutation.isPending ? 'Recording…' : 'Mark as Renewed'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

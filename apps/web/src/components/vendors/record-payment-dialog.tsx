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
import { useRecordPayment } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

export interface RecordPaymentDialogProps {
  billId: string;
  outstandingAmount: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Atomic on the backend (founder decision 2026-07-23): this one action
 * creates the payment AND posts its journal entry together, or neither
 * happens. Unlike Client Due's Record Receipt, this is an outflow — the
 * Two-Check Rule (BR-19) can genuinely reject it if the chosen Money
 * Location doesn't currently hold enough. */
export function RecordPaymentDialog({
  billId,
  outstandingAmount,
  open,
  onOpenChange,
}: RecordPaymentDialogProps) {
  const [amount, setAmount] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const mutation = useRecordPayment(billId);
  const notify = useNotify();

  function reset() {
    setAmount('');
    setMoneyAccountId('');
    mutation.reset();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      { amount, moneyAccountId },
      {
        onSuccess: () => {
          // V-01: "ledger" is a Tier 1 term and a toast is user-facing
          // copy. What the reader needs to know is that the supplier now
          // owes less, not which internal record moved.
          notify.notifySuccess(
            'Payment recorded',
            'This supplier’s outstanding balance has gone down.',
          );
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
            <DialogTitle>Record a Payment</DialogTitle>
            <DialogDescription>
              Still owed: {outstandingAmount}. Saved the moment you record it — and turned down if
              the Money Location you pick doesn't hold enough.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="payment-amount">Amount</Label>
              <Input
                id="payment-amount"
                inputMode="decimal"
                pattern={AMOUNT_PATTERN}
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="payment-money-account">Paid from</Label>
              <MoneyAccountSelect
                id="payment-money-account"
                value={moneyAccountId}
                onChange={setMoneyAccountId}
                required
              />
            </div>
            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't record this payment</AlertTitle>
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
              {mutation.isPending ? 'Recording…' : 'Record Payment'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

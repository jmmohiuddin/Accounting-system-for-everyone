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
import { AccountSelect } from '@/components/journal/account-select.js';
import { useCreateBudget } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';
import { firstOfCurrentMonthIso } from '@/lib/current-month.js';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

export interface CreateBudgetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** One Budget row per EXPENSE category per calendar month (founder
 * decision 2026-08-10) — no recurring/auto-copy-forward/templates, so
 * this form only ever creates a single month's limit. */
export function CreateBudgetDialog({ open, onOpenChange }: CreateBudgetDialogProps) {
  const [categoryAccountCode, setCategoryAccountCode] = useState('');
  const [month, setMonth] = useState(() => firstOfCurrentMonthIso().slice(0, 7));
  const [amount, setAmount] = useState('');
  const mutation = useCreateBudget();
  const notify = useNotify();

  function reset() {
    setCategoryAccountCode('');
    setMonth(firstOfCurrentMonthIso().slice(0, 7));
    setAmount('');
    mutation.reset();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      { categoryAccountCode, month, amount },
      {
        onSuccess: () => {
          notify.notifySuccess('Budget created', 'A spending limit is now tracked for this month.');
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
            <DialogTitle>New Budget</DialogTitle>
            <DialogDescription>
              Set a monthly spending limit for one expense category. This never blocks a posting —
              it's only a nudge once spending gets close.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="budget-category">Category</Label>
              <AccountSelect
                id="budget-category"
                type="EXPENSE"
                value={categoryAccountCode}
                onChange={setCategoryAccountCode}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="budget-month">Month</Label>
              <Input
                id="budget-month"
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="budget-amount">Budget amount</Label>
              <Input
                id="budget-amount"
                inputMode="decimal"
                pattern={AMOUNT_PATTERN}
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
            </div>
            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't create this Budget</AlertTitle>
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
              {mutation.isPending ? 'Creating…' : 'Create Budget'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

import { useEffect, useState, type FormEvent } from 'react';
import type { BudgetDto } from '@nfos/shared';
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
import { useUpdateBudget } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

export interface EditBudgetDialogProps {
  budget: BudgetDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Amount-only edit — a Budget's category and month never change once
 * created (founder decision 2026-08-10); archive it and create a fresh
 * one instead. */
export function EditBudgetDialog({ budget, open, onOpenChange }: EditBudgetDialogProps) {
  const [amount, setAmount] = useState(budget.amount);
  const mutation = useUpdateBudget();
  const notify = useNotify();

  useEffect(() => {
    if (open) setAmount(budget.amount);
  }, [open, budget.amount]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      { id: budget.id, input: { amount } },
      {
        onSuccess: () => {
          notify.notifySuccess('Budget updated', 'The spending limit has been changed.');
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
            <DialogTitle>Edit Budget</DialogTitle>
            <DialogDescription>
              {budget.categoryAccountName} — {formatMonthLabel(budget.month)}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="budget-edit-amount">Budget amount</Label>
              <Input
                id="budget-edit-amount"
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
                <AlertTitle>Couldn't update this Budget</AlertTitle>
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

function formatMonthLabel(monthIso: string): string {
  return new Date(monthIso).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

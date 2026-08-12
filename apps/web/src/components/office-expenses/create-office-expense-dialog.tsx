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
import { Textarea } from '@/components/ui/textarea.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { MoneyAccountSelect } from '@/components/journal/money-account-select.js';
import { ProofUpload } from '@/components/documents/proof-upload.js';
import { useCreateOfficeExpense, useUploadDocument } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

/** Grows a textarea to fit its content on every keystroke, instead of a
 * fixed box with a manual drag-handle. */
function autoGrow(event: FormEvent<HTMLTextAreaElement>) {
  const el = event.currentTarget;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

export interface CreateOfficeExpenseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Posts through the existing Journal/Transaction Engine to one fixed GL
 * account, 6900 Office Expenses (founder decision 2026-08-09) — this form
 * only ever collects the register's own metadata. */
export function CreateOfficeExpenseDialog({ open, onOpenChange }: CreateOfficeExpenseDialogProps) {
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [responsiblePerson, setResponsiblePerson] = useState('');
  const [note, setNote] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const mutation = useCreateOfficeExpense();
  const uploadMutation = useUploadDocument();
  const notify = useNotify();

  function reset() {
    setCategory('');
    setDescription('');
    setAmount('');
    setMoneyAccountId('');
    setResponsiblePerson('');
    setNote('');
    setProofFile(null);
    mutation.reset();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      {
        category,
        description: description || undefined,
        amount,
        moneyAccountId,
        responsiblePerson,
        note: note || undefined,
      },
      {
        onSuccess: (expense) => {
          notify.notifySuccess('Office expense recorded', 'Posted to the ledger.');
          // The expense itself is already safely recorded at this point —
          // proof is supplementary, so a failed upload here must never
          // look like the expense itself failed.
          if (proofFile) {
            uploadMutation.mutate(
              {
                file: proofFile,
                documentType: 'Receipt/Bill',
                linkedEntityType: 'office-expense',
                linkedEntityId: expense.id,
              },
              {
                onError: () =>
                  notify.notifySuccess(
                    'Office expense recorded',
                    "The expense was saved, but the proof file couldn't be uploaded. You can attach it later from this row's Documents button.",
                  ),
              },
            );
          }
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
            <DialogTitle>New Office Expense</DialogTitle>
            <DialogDescription>
              Posts a real journal entry immediately (6900 Office Expenses).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="expense-category">Category</Label>
              <Input
                id="expense-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="e.g. Internet, Rent, Snacks, Stationery"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="expense-amount">Amount</Label>
              <Input
                id="expense-amount"
                inputMode="decimal"
                pattern={AMOUNT_PATTERN}
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="expense-money-account">Paid from</Label>
              <MoneyAccountSelect
                id="expense-money-account"
                value={moneyAccountId}
                onChange={setMoneyAccountId}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="expense-responsible">Responsible person</Label>
              <Input
                id="expense-responsible"
                value={responsiblePerson}
                onChange={(e) => setResponsiblePerson(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="expense-description">Description</Label>
              <Textarea
                id="expense-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                onInput={autoGrow}
                placeholder="Optional"
                rows={1}
                className="min-h-0 resize-none overflow-hidden"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="expense-note">Note</Label>
              <Textarea
                id="expense-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onInput={autoGrow}
                placeholder="Optional"
                rows={1}
                className="min-h-0 resize-none overflow-hidden"
              />
            </div>
            <ProofUpload value={proofFile} onChange={setProofFile} />
            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't record this expense</AlertTitle>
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
              {mutation.isPending ? 'Recording…' : 'Record Expense'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

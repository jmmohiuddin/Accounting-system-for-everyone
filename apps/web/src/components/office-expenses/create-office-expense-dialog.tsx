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

/** Every field this form collects, all optional — the shape a caller
 * hands in to pre-fill it. Proof is absent on purpose: a `File` cannot be
 * carried over from an earlier expense, and the receipt for last month's
 * bill is not evidence for this month's. */
export interface OfficeExpenseInitialValues {
  category?: string;
  description?: string;
  amount?: string;
  moneyAccountId?: string;
  responsiblePerson?: string;
  note?: string;
}

export interface CreateOfficeExpenseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Handed the posted entry's id so the caller can show the founder what
   * it did, in plain language (FR-32). Optional: without it this dialog
   * falls back to the toast it always showed.
   */
  onPosted?: (journalEntryId: string) => void;
  /**
   * Pre-fills the form (FR-35, "repeat a recent action").
   *
   * Read once, when this dialog mounts — a caller that needs to pre-fill
   * with something different mounts it under a different `key`. That is
   * deliberate: syncing an `initialValues` prop into state on every change
   * would let a background refetch overwrite what the founder has already
   * typed into a form that is open in front of them.
   *
   * Pre-filling never submits. The founder still presses Record, because a
   * recorded entry is permanent and a mis-tapped repeat would need a
   * correction that both entries then carry forever.
   */
  initialValues?: OfficeExpenseInitialValues;
}

/** Posts through the existing Journal/Transaction Engine to one fixed GL
 * account, 6900 Office Expenses (founder decision 2026-08-09) — this form
 * only ever collects the register's own metadata. */
export function CreateOfficeExpenseDialog({
  open,
  onOpenChange,
  onPosted,
  initialValues,
}: CreateOfficeExpenseDialogProps) {
  const [category, setCategory] = useState(initialValues?.category ?? '');
  const [description, setDescription] = useState(initialValues?.description ?? '');
  const [amount, setAmount] = useState(initialValues?.amount ?? '');
  const [moneyAccountId, setMoneyAccountId] = useState(initialValues?.moneyAccountId ?? '');
  const [responsiblePerson, setResponsiblePerson] = useState(
    initialValues?.responsiblePerson ?? '',
  );
  const [note, setNote] = useState(initialValues?.note ?? '');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const mutation = useCreateOfficeExpense();
  const uploadMutation = useUploadDocument();
  const notify = useNotify();

  /** Back to where the form started, which is `initialValues` when there
   * were any — clearing to blank after a repeat would throw away the very
   * thing the caller opened this dialog to provide. */
  function reset() {
    setCategory(initialValues?.category ?? '');
    setDescription(initialValues?.description ?? '');
    setAmount(initialValues?.amount ?? '');
    setMoneyAccountId(initialValues?.moneyAccountId ?? '');
    setResponsiblePerson(initialValues?.responsiblePerson ?? '');
    setNote(initialValues?.note ?? '');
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
          if (onPosted) {
            onPosted(expense.journalEntryId);
          } else {
            notify.notifySuccess('Office expense recorded', 'It is saved.');
          }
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
              Saved the moment you record it, and the money comes out of the Money Location you pick
              below.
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

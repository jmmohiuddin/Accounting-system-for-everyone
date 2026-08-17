import { useState, type FormEvent } from 'react';
import type { MoneyDepositReason } from '@nfos/shared';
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
import { Textarea } from '@/components/ui/textarea.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { MoneyAccountSelect } from '@/components/journal/money-account-select.js';
import { FounderSelect } from '@/components/journal/founder-select.js';
import { ProofUpload } from '@/components/documents/proof-upload.js';
import { useCreateMoneyDeposit, useUploadDocument } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';
import { MONEY_DEPOSIT_REASON_LABELS } from '@/lib/money-deposit-reason.js';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

const REASON_OPTIONS: { value: MoneyDepositReason; label: string }[] = (
  Object.entries(MONEY_DEPOSIT_REASON_LABELS) as [MoneyDepositReason, string][]
).map(([value, label]) => ({ value, label }));

/** Grows a textarea to fit its content on every keystroke, instead of a
 * fixed box with a manual drag-handle. */
function autoGrow(event: FormEvent<HTMLTextAreaElement>) {
  const el = event.currentTarget;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

/** Every field this form collects, all optional — the shape a caller hands
 * in to pre-fill it. Proof is absent on purpose: a `File` cannot be carried
 * over from an earlier deposit, and last month's slip does not evidence
 * this month's. */
export interface MoneyDepositInitialValues {
  amount?: string;
  moneyAccountId?: string;
  reason?: MoneyDepositReason;
  relatedFounderId?: string;
  note?: string;
}

export interface AddMoneyDialogProps {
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
   * with something different mounts it under a different `key`. Syncing the
   * prop into state on every change would let a background refetch
   * overwrite what the founder has already typed into an open form.
   *
   * Pre-filling never submits. The founder still presses Add Money, because
   * a recorded entry is permanent and a mis-tapped repeat would need a
   * correction that both entries then carry forever.
   */
  initialValues?: MoneyDepositInitialValues;
}

/** "Add Money to an Account" (founder direction 2026-08-12) — the reason
 * a founder picks decides the accounting behind the scenes (which GL
 * account this credits); nobody has to know or choose one directly. Posts
 * through the existing Journal/Transaction Engine, same discipline as
 * Office Expense. */
export function AddMoneyDialog({
  open,
  onOpenChange,
  onPosted,
  initialValues,
}: AddMoneyDialogProps) {
  const [amount, setAmount] = useState(initialValues?.amount ?? '');
  const [moneyAccountId, setMoneyAccountId] = useState(initialValues?.moneyAccountId ?? '');
  const [reason, setReason] = useState<MoneyDepositReason>(
    initialValues?.reason ?? 'OWNER_CAPITAL',
  );
  const [relatedFounderId, setRelatedFounderId] = useState(initialValues?.relatedFounderId ?? '');
  const [note, setNote] = useState(initialValues?.note ?? '');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const mutation = useCreateMoneyDeposit();
  const uploadMutation = useUploadDocument();
  const notify = useNotify();

  const needsFounder = reason === 'OWNER_CAPITAL' || reason === 'FOUNDER_LOAN';

  /** Back to where the form started, which is `initialValues` when there
   * were any — clearing to blank after a repeat would throw away the very
   * thing the caller opened this dialog to provide. */
  function reset() {
    setAmount(initialValues?.amount ?? '');
    setMoneyAccountId(initialValues?.moneyAccountId ?? '');
    setReason(initialValues?.reason ?? 'OWNER_CAPITAL');
    setRelatedFounderId(initialValues?.relatedFounderId ?? '');
    setNote(initialValues?.note ?? '');
    setProofFile(null);
    mutation.reset();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      {
        amount,
        moneyAccountId,
        reason,
        relatedFounderId: needsFounder ? relatedFounderId : undefined,
        note: note || undefined,
      },
      {
        onSuccess: (deposit) => {
          if (onPosted) {
            onPosted(deposit.journalEntryId);
          } else {
            notify.notifySuccess('Money added', 'It is saved.');
          }
          // The deposit itself is already safely recorded at this point —
          // proof is supplementary, so a failed upload here must never
          // look like the deposit itself failed.
          if (proofFile) {
            uploadMutation.mutate(
              {
                file: proofFile,
                documentType: 'Deposit Proof',
                linkedEntityType: 'money-deposit',
                linkedEntityId: deposit.id,
              },
              {
                onError: () =>
                  notify.notifySuccess(
                    'Money added',
                    "It was saved, but the proof file couldn't be uploaded. You can attach it later.",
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
            <DialogTitle>Add Money</DialogTitle>
            <DialogDescription>
              Saved the moment you record it, and the money goes into the Money Location you pick
              below.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="deposit-reason">Where did this come from</Label>
              <Select
                id="deposit-reason"
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value as MoneyDepositReason);
                  setRelatedFounderId('');
                }}
                required
              >
                {REASON_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>
            {needsFounder && (
              <div className="space-y-1.5">
                <Label htmlFor="deposit-founder">Which founder</Label>
                <FounderSelect
                  id="deposit-founder"
                  value={relatedFounderId}
                  onChange={setRelatedFounderId}
                  required
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="deposit-amount">Amount</Label>
              <Input
                id="deposit-amount"
                inputMode="decimal"
                pattern={AMOUNT_PATTERN}
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="deposit-money-account">Added to</Label>
              <MoneyAccountSelect
                id="deposit-money-account"
                value={moneyAccountId}
                onChange={setMoneyAccountId}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="deposit-note">Note</Label>
              <Textarea
                id="deposit-note"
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
                <AlertTitle>Couldn't add this money</AlertTitle>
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
              {mutation.isPending ? 'Adding…' : 'Add Money'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

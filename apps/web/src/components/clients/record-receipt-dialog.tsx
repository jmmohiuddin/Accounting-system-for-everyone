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
import { ProofUpload } from '@/components/documents/proof-upload.js';
import { useRecordReceipt, useUploadDocument } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

export interface RecordReceiptDialogProps {
  invoiceId: string;
  outstandingAmount: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Handed the posted entry's id so the caller can show the founder what
   * it did, in plain language (FR-32). Optional: without it this dialog
   * falls back to the toast it always showed.
   */
  onPosted?: (journalEntryId: string) => void;
}

/** Atomic on the backend (founder decision 2026-07-23): this one action
 * creates the receipt AND posts its journal entry together, or neither
 * happens. */
export function RecordReceiptDialog({
  invoiceId,
  outstandingAmount,
  open,
  onOpenChange,
  onPosted,
}: RecordReceiptDialogProps) {
  const [amount, setAmount] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [method, setMethod] = useState('');
  const [note, setNote] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const mutation = useRecordReceipt(invoiceId);
  const uploadMutation = useUploadDocument();
  const notify = useNotify();

  function reset() {
    setAmount('');
    setMoneyAccountId('');
    setMethod('');
    setNote('');
    setProofFile(null);
    mutation.reset();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      { amount, moneyAccountId, method: method || undefined, note: note || undefined },
      {
        onSuccess: (receipt) => {
          if (onPosted) {
            onPosted(receipt.journalEntryId);
          } else {
            notify.notifySuccess('Receipt recorded', 'It is saved.');
          }
          // The receipt itself is already safely recorded at this point —
          // proof is supplementary, so a failed upload here must never
          // look like the receipt itself failed.
          if (proofFile) {
            uploadMutation.mutate(
              {
                file: proofFile,
                documentType: 'Payment Proof',
                linkedEntityType: 'receipt',
                linkedEntityId: receipt.id,
              },
              {
                onError: () =>
                  notify.notifySuccess(
                    'Receipt recorded',
                    "The receipt was saved, but the proof file couldn't be uploaded. You can attach it later from the invoice's Documents section.",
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
            <DialogTitle>Record a Receipt</DialogTitle>
            <DialogDescription>
              Still unpaid: {outstandingAmount}. Saved the moment you record it, and the money lands
              in the Money Location you pick below.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="receipt-amount">Amount</Label>
              <Input
                id="receipt-amount"
                inputMode="decimal"
                pattern={AMOUNT_PATTERN}
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="receipt-money-account">Received into</Label>
              <MoneyAccountSelect
                id="receipt-money-account"
                value={moneyAccountId}
                onChange={setMoneyAccountId}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="receipt-method">Payment method</Label>
              <Input
                id="receipt-method"
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                placeholder="Optional — e.g. Bank transfer, bKash, Cash"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="receipt-note">Note</Label>
              <Input
                id="receipt-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional"
              />
            </div>
            <ProofUpload value={proofFile} onChange={setProofFile} />
            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't record this receipt</AlertTitle>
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
              {mutation.isPending ? 'Recording…' : 'Record Receipt'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

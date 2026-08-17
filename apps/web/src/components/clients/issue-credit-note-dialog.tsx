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
import { Select } from '@/components/ui/select.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { useRecordCreditNote } from '@/query/hooks/use-credit-notes.js';
import type { CreditNoteKind } from '@/api/endpoints/credit-notes.js';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

/**
 * Reducing an invoice without any money changing hands — FR-74 and FR-77.
 *
 * The backend for this has been complete and unreachable: `POST /invoices/
 * :id/credit-notes` posts the whole thing atomically and routes a write-off
 * to Bad Debt Expense. This dialog is the first thing in the product that
 * calls it.
 *
 * ── The three kinds are three different facts ───────────────────────────
 *
 * They are not three labels on one action, which is why the reason for
 * each is spelled out beside the choice rather than left to a help page
 * (D5 — explain at the point of consequence). Writing off a debt is a cost
 * the business absorbed; a return undoes a sale; a discount reduces one.
 * Picking the wrong one puts the amount in the wrong place on the year's
 * figures, and nothing on screen would look wrong afterwards.
 *
 * ── The surprise this dialog exists to head off ─────────────────────────
 *
 * No money moves. Every other way of reducing what a customer owes — a
 * receipt — involves cash arriving somewhere, and a founder who has only
 * ever recorded receipts will reasonably expect a money location to be
 * asked for. So the dialog says it, in the description, before the form.
 *
 * ── Vocabulary (V-01) ───────────────────────────────────────────────────
 *
 * "Credit note" is the one sanctioned phrase (`tier1-terms.ts`
 * ALLOWED_PHRASES) and everything else here is written to avoid the banned
 * words rather than around them: nothing on this form says posts, entry,
 * or the name of an account. The PLURAL "credit notes" is deliberately not
 * used anywhere a Simple-mode reader can see it — the allowance is spelled
 * for the singular phrase, so the plural would leak the word `credit` on
 * its own.
 */
export interface IssueCreditNoteDialogProps {
  invoiceId: string;
  invoiceNumber: string;
  /** Already formatted by the caller — this dialog never formats money it
   * was not given. */
  outstandingAmount: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Handed the posted entry's id so the caller can show what it did, in
   * plain language. */
  onPosted?: (journalEntryId: string) => void;
}

interface KindOption {
  value: CreditNoteKind;
  label: string;
  /** What this choice means for the business, in one sentence. */
  consequence: string;
}

const KINDS: KindOption[] = [
  {
    value: 'BAD_DEBT_WRITE_OFF',
    label: 'They are not going to pay',
    consequence:
      'The amount stops being money owed to you and becomes a cost the business absorbed this year.',
  },
  {
    value: 'SALES_RETURN',
    label: 'They sent the work back',
    consequence:
      'The sale is undone: your income goes down by the amount, and they no longer owe it.',
  },
  {
    value: 'SALES_DISCOUNT',
    label: 'You agreed to take less',
    consequence: 'Your income for this sale goes down by the amount you gave up.',
  },
];

export function IssueCreditNoteDialog({
  invoiceId,
  invoiceNumber,
  outstandingAmount,
  open,
  onOpenChange,
  onPosted,
}: IssueCreditNoteDialogProps) {
  const [amount, setAmount] = useState('');
  const [kind, setKind] = useState<CreditNoteKind>('BAD_DEBT_WRITE_OFF');
  const [reason, setReason] = useState('');
  const mutation = useRecordCreditNote(invoiceId);
  const notify = useNotify();

  const selected = KINDS.find((option) => option.value === kind) ?? KINDS[0]!;

  function reset() {
    setAmount('');
    setKind('BAD_DEBT_WRITE_OFF');
    setReason('');
    mutation.reset();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      { amount, kind, reason },
      {
        onSuccess: (note) => {
          if (onPosted) {
            onPosted(note.journalEntryId);
          } else {
            notify.notifySuccess('Recorded', `${invoiceNumber} has been reduced. No money moved.`);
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
            <DialogTitle>Issue a credit note</DialogTitle>
            <DialogDescription>
              This reduces what {invoiceNumber} says the customer owes, permanently. Still unpaid:{' '}
              {outstandingAmount}. No money moves — nothing leaves or arrives in any of your money
              locations.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="credit-note-amount">Amount to take off</Label>
              <Input
                id="credit-note-amount"
                inputMode="decimal"
                pattern={AMOUNT_PATTERN}
                placeholder="0.00"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="credit-note-kind">What happened</Label>
              <Select
                id="credit-note-kind"
                value={kind}
                onChange={(event) => setKind(event.target.value as CreditNoteKind)}
                aria-describedby="credit-note-kind-consequence"
                required
              >
                {KINDS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
              {/* D5 / F-03: the hint sits below the field and states the
                  consequence of the choice, which is the thing that differs
                  between the three. */}
              <p id="credit-note-kind-consequence" className="text-xs text-muted-foreground">
                {selected.consequence}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="credit-note-reason">Why</Label>
              <Input
                id="credit-note-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="e.g. Chased four times, business has closed"
                aria-describedby="credit-note-reason-hint"
                required
              />
              <p id="credit-note-reason-hint" className="text-xs text-muted-foreground">
                This is the only record of why the amount came off. Write it for whoever reads the
                books next year.
              </p>
            </div>

            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't record this</AlertTitle>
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
              {mutation.isPending ? 'Recording…' : 'Take this off the invoice'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

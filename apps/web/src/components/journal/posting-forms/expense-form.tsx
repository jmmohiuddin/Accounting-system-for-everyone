import { useState, type FormEvent } from 'react';
import type { JournalEntryDto } from '@nfos/shared';
import { useRecordExpense, useUploadDocument } from '@/query';
import { useNotify } from '@/providers';
import { AccountSelect } from '../account-select.js';
import { MoneyAccountSelect } from '../money-account-select.js';
import { FormField } from '../form-field.js';
import { PostingFormShell } from '../posting-form-shell.js';
import { Input } from '@/components/ui/input.js';
import { Textarea } from '@/components/ui/textarea.js';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

/**
 * ── FR-34: the receipt is captured where the expense is (UX-09) ──────────
 *
 * The proof slot is filled here rather than left to a later "attach a
 * document" step, and it is filled with `CaptureDropzone`, which carries
 * `capture="environment"` — the phone camera. The control this replaces for
 * this flow (`components/documents/proof-upload.tsx`) has a plain
 * `<input type="file">` with no capture attribute at all, so the
 * photograph-the-receipt requirement was built and reached no user.
 *
 * The upload runs AFTER the entry is posted, because a document has to link
 * to something that exists. A failed upload never blocks, undoes or delays
 * the financial record — the money is recorded either way, and the founder is
 * told plainly that the file did not make it. Same order, and the same
 * promise, as the three existing proof flows.
 */
export function ExpenseForm({
  onPosted,
  onCancel,
}: {
  onPosted: (entry: JournalEntryDto) => void;
  onCancel: () => void;
}) {
  const [categoryAccountCode, setCategoryAccountCode] = useState('');
  const [amount, setAmount] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const [description, setDescription] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const mutation = useRecordExpense();
  const uploadMutation = useUploadDocument();
  const notify = useNotify();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      {
        categoryAccountCode,
        amount,
        moneyAccountId,
        entryDate: entryDate || undefined,
        description: description || undefined,
      },
      {
        onSuccess: (entry) => {
          if (!proofFile) {
            onPosted(entry);
            return;
          }
          uploadMutation.mutate(
            {
              file: proofFile,
              documentType: 'Receipt/Bill',
              linkedEntityType: 'journal-entry',
              linkedEntityId: entry.id,
            },
            {
              // Not an inline field error (F-04 governs fields): by the time
              // this resolves the form is gone and the money is already
              // recorded, so this is an outcome notice about a side effect —
              // which is what the three existing proof flows do too.
              onError: () =>
                notify.notifySuccess(
                  'Recorded, but the photo did not attach',
                  'Your expense is safely recorded. The file could not be uploaded — you can attach it to this entry later from the Documents vault.',
                ),
              onSettled: () => onPosted(entry),
            },
          );
        },
      },
    );
  }

  return (
    <PostingFormShell
      title="Record an Expense"
      description="Money leaving a Money Location for a business cost."
      error={mutation.error}
      isSubmitting={mutation.isPending || uploadMutation.isPending}
      onSubmit={handleSubmit}
      onCancel={onCancel}
      proof={{
        label: 'Attach the receipt',
        files: proofFile
          ? [{ id: 'proof', name: proofFile.name, status: 'attached' as const }]
          : [],
        // One receipt per expense: a second pick replaces the first rather
        // than silently queueing two files the backend will never both link.
        onFilesSelected: (files) => setProofFile(files[0] ?? null),
        onRemove: () => setProofFile(null),
      }}
    >
      <FormField id="expense-category" label="Category">
        <AccountSelect
          id="expense-category"
          type="EXPENSE"
          value={categoryAccountCode}
          onChange={setCategoryAccountCode}
          required
        />
      </FormField>
      <FormField id="expense-money-account" label="Paid from">
        <MoneyAccountSelect
          id="expense-money-account"
          value={moneyAccountId}
          onChange={setMoneyAccountId}
          required
        />
      </FormField>
      <FormField id="expense-amount" label="Amount">
        <Input
          id="expense-amount"
          inputMode="decimal"
          pattern={AMOUNT_PATTERN}
          placeholder="0.00"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
        />
      </FormField>
      <FormField id="expense-date" label="Date" hint="Defaults to today if left blank.">
        <Input
          id="expense-date"
          type="date"
          value={entryDate}
          onChange={(e) => setEntryDate(e.target.value)}
        />
      </FormField>
      <FormField id="expense-description" label="Description (optional)">
        <Textarea
          id="expense-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </FormField>
    </PostingFormShell>
  );
}

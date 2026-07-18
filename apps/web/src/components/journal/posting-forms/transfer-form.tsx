import { useState, type FormEvent } from 'react';
import type { JournalEntryDto } from '@nfos/shared';
import { useRecordTransfer } from '@/query';
import { MoneyAccountSelect } from '../money-account-select.js';
import { FormField } from '../form-field.js';
import { PostingFormShell } from '../posting-form-shell.js';
import { Input } from '@/components/ui/input.js';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

export function TransferForm({
  onPosted,
  onCancel,
}: {
  onPosted: (entry: JournalEntryDto) => void;
  onCancel: () => void;
}) {
  const [fromMoneyAccountId, setFromMoneyAccountId] = useState('');
  const [toMoneyAccountId, setToMoneyAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const mutation = useRecordTransfer();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      { fromMoneyAccountId, toMoneyAccountId, amount, entryDate: entryDate || undefined },
      { onSuccess: onPosted },
    );
  }

  return (
    <PostingFormShell
      title="Move Money"
      description="Move money between two of your own Money Locations."
      error={mutation.error}
      isSubmitting={mutation.isPending}
      onSubmit={handleSubmit}
      onCancel={onCancel}
    >
      <FormField id="transfer-from" label="From">
        <MoneyAccountSelect
          id="transfer-from"
          value={fromMoneyAccountId}
          onChange={setFromMoneyAccountId}
          required
        />
      </FormField>
      <FormField id="transfer-to" label="To">
        <MoneyAccountSelect
          id="transfer-to"
          value={toMoneyAccountId}
          onChange={setToMoneyAccountId}
          excludeId={fromMoneyAccountId}
          required
        />
      </FormField>
      <FormField id="transfer-amount" label="Amount">
        <Input
          id="transfer-amount"
          inputMode="decimal"
          pattern={AMOUNT_PATTERN}
          placeholder="0.00"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
        />
      </FormField>
      <FormField id="transfer-date" label="Date" hint="Defaults to today if left blank.">
        <Input
          id="transfer-date"
          type="date"
          value={entryDate}
          onChange={(e) => setEntryDate(e.target.value)}
        />
      </FormField>
    </PostingFormShell>
  );
}

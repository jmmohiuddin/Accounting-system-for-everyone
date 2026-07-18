import { useState, type FormEvent } from 'react';
import type { JournalEntryDto } from '@nfos/shared';
import { useRecordAssetConversion } from '@/query';
import { MoneyAccountSelect } from '../money-account-select.js';
import { FormField } from '../form-field.js';
import { PostingFormShell } from '../posting-form-shell.js';
import { Input } from '@/components/ui/input.js';
import { Textarea } from '@/components/ui/textarea.js';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

export function AssetConversionForm({
  onPosted,
  onCancel,
}: {
  onPosted: (entry: JournalEntryDto) => void;
  onCancel: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const [description, setDescription] = useState('');
  const mutation = useRecordAssetConversion();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      { amount, moneyAccountId, entryDate: entryDate || undefined, description },
      { onSuccess: onPosted },
    );
  }

  return (
    <PostingFormShell
      title="Record an Asset Conversion"
      description="Money converted into a non-cash company asset."
      error={mutation.error}
      isSubmitting={mutation.isPending}
      onSubmit={handleSubmit}
      onCancel={onCancel}
    >
      <FormField id="asset-money-account" label="Paid from">
        <MoneyAccountSelect
          id="asset-money-account"
          value={moneyAccountId}
          onChange={setMoneyAccountId}
          required
        />
      </FormField>
      <FormField id="asset-amount" label="Amount">
        <Input
          id="asset-amount"
          inputMode="decimal"
          pattern={AMOUNT_PATTERN}
          placeholder="0.00"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
        />
      </FormField>
      <FormField id="asset-date" label="Date" hint="Defaults to today if left blank.">
        <Input
          id="asset-date"
          type="date"
          value={entryDate}
          onChange={(e) => setEntryDate(e.target.value)}
        />
      </FormField>
      <FormField id="asset-description" label="What was bought">
        <Textarea
          id="asset-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          required
        />
      </FormField>
    </PostingFormShell>
  );
}

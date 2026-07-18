import { useState, type FormEvent } from 'react';
import type { JournalEntryDto } from '@nfos/shared';
import { useRecordIncome } from '@/query';
import { AccountSelect } from '../account-select.js';
import { MoneyAccountSelect } from '../money-account-select.js';
import { FormField } from '../form-field.js';
import { PostingFormShell } from '../posting-form-shell.js';
import { Input } from '@/components/ui/input.js';
import { Textarea } from '@/components/ui/textarea.js';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

export function IncomeForm({
  onPosted,
  onCancel,
}: {
  onPosted: (entry: JournalEntryDto) => void;
  onCancel: () => void;
}) {
  const [revenueAccountCode, setRevenueAccountCode] = useState('');
  const [amount, setAmount] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const [description, setDescription] = useState('');
  const mutation = useRecordIncome();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      {
        revenueAccountCode,
        amount,
        moneyAccountId,
        entryDate: entryDate || undefined,
        description: description || undefined,
      },
      { onSuccess: onPosted },
    );
  }

  return (
    <PostingFormShell
      title="Record Income"
      description="Money arriving in a Money Location as revenue."
      error={mutation.error}
      isSubmitting={mutation.isPending}
      onSubmit={handleSubmit}
      onCancel={onCancel}
    >
      <FormField id="income-category" label="Revenue category">
        <AccountSelect
          id="income-category"
          type="REVENUE"
          value={revenueAccountCode}
          onChange={setRevenueAccountCode}
          required
        />
      </FormField>
      <FormField id="income-money-account" label="Received into">
        <MoneyAccountSelect
          id="income-money-account"
          value={moneyAccountId}
          onChange={setMoneyAccountId}
          required
        />
      </FormField>
      <FormField id="income-amount" label="Amount">
        <Input
          id="income-amount"
          inputMode="decimal"
          pattern={AMOUNT_PATTERN}
          placeholder="0.00"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
        />
      </FormField>
      <FormField id="income-date" label="Date" hint="Defaults to today if left blank.">
        <Input
          id="income-date"
          type="date"
          value={entryDate}
          onChange={(e) => setEntryDate(e.target.value)}
        />
      </FormField>
      <FormField id="income-description" label="Description (optional)">
        <Textarea
          id="income-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </FormField>
    </PostingFormShell>
  );
}

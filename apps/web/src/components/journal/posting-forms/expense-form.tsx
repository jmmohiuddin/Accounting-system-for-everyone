import { useState, type FormEvent } from 'react';
import type { JournalEntryDto } from '@nfos/shared';
import { useRecordExpense } from '@/query';
import { AccountSelect } from '../account-select.js';
import { MoneyAccountSelect } from '../money-account-select.js';
import { FormField } from '../form-field.js';
import { PostingFormShell } from '../posting-form-shell.js';
import { Input } from '@/components/ui/input.js';
import { Textarea } from '@/components/ui/textarea.js';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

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
  const mutation = useRecordExpense();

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
      { onSuccess: onPosted },
    );
  }

  return (
    <PostingFormShell
      title="Record an Expense"
      description="Money leaving a Money Location for a business cost."
      error={mutation.error}
      isSubmitting={mutation.isPending}
      onSubmit={handleSubmit}
      onCancel={onCancel}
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

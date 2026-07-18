import { useState, type FormEvent } from 'react';
import type { JournalEntryDto } from '@nfos/shared';
import { useRecordClientPayment } from '@/query';
import { AccountSelect } from '../account-select.js';
import { MoneyAccountSelect } from '../money-account-select.js';
import { FormField } from '../form-field.js';
import { PostingFormShell } from '../posting-form-shell.js';
import { Input } from '@/components/ui/input.js';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

export function ClientPaymentForm({
  onPosted,
  onCancel,
}: {
  onPosted: (entry: JournalEntryDto) => void;
  onCancel: () => void;
}) {
  const [clientName, setClientName] = useState('');
  const [revenueAccountCode, setRevenueAccountCode] = useState('');
  const [amount, setAmount] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const mutation = useRecordClientPayment();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      { clientName, revenueAccountCode, amount, moneyAccountId, entryDate: entryDate || undefined },
      { onSuccess: onPosted },
    );
  }

  return (
    <PostingFormShell
      title="Record a Client Payment"
      description="A payment received from a named client."
      error={mutation.error}
      isSubmitting={mutation.isPending}
      onSubmit={handleSubmit}
      onCancel={onCancel}
    >
      <FormField id="client-name" label="Client name">
        <Input
          id="client-name"
          value={clientName}
          onChange={(e) => setClientName(e.target.value)}
          required
        />
      </FormField>
      <FormField id="client-category" label="Revenue category">
        <AccountSelect
          id="client-category"
          type="REVENUE"
          value={revenueAccountCode}
          onChange={setRevenueAccountCode}
          required
        />
      </FormField>
      <FormField id="client-money-account" label="Received into">
        <MoneyAccountSelect
          id="client-money-account"
          value={moneyAccountId}
          onChange={setMoneyAccountId}
          required
        />
      </FormField>
      <FormField id="client-amount" label="Amount">
        <Input
          id="client-amount"
          inputMode="decimal"
          pattern={AMOUNT_PATTERN}
          placeholder="0.00"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
        />
      </FormField>
      <FormField id="client-date" label="Date" hint="Defaults to today if left blank.">
        <Input
          id="client-date"
          type="date"
          value={entryDate}
          onChange={(e) => setEntryDate(e.target.value)}
        />
      </FormField>
    </PostingFormShell>
  );
}

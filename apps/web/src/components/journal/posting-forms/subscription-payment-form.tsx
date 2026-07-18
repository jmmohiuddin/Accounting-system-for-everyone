import { useState, type FormEvent } from 'react';
import type { JournalEntryDto } from '@nfos/shared';
import { useRecordSubscriptionPayment } from '@/query';
import { AccountSelect } from '../account-select.js';
import { MoneyAccountSelect } from '../money-account-select.js';
import { FormField } from '../form-field.js';
import { PostingFormShell } from '../posting-form-shell.js';
import { Input } from '@/components/ui/input.js';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

export function SubscriptionPaymentForm({
  onPosted,
  onCancel,
}: {
  onPosted: (entry: JournalEntryDto) => void;
  onCancel: () => void;
}) {
  const [subscriptionName, setSubscriptionName] = useState('');
  const [categoryAccountCode, setCategoryAccountCode] = useState('');
  const [amount, setAmount] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const mutation = useRecordSubscriptionPayment();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      {
        subscriptionName,
        categoryAccountCode: categoryAccountCode || undefined,
        amount,
        moneyAccountId,
        entryDate: entryDate || undefined,
      },
      { onSuccess: onPosted },
    );
  }

  return (
    <PostingFormShell
      title="Record a Subscription Payment"
      description="A recurring tool/subscription payment."
      error={mutation.error}
      isSubmitting={mutation.isPending}
      onSubmit={handleSubmit}
      onCancel={onCancel}
    >
      <FormField id="subscription-name" label="Subscription / tool name">
        <Input
          id="subscription-name"
          value={subscriptionName}
          onChange={(e) => setSubscriptionName(e.target.value)}
          required
        />
      </FormField>
      <FormField
        id="subscription-category"
        label="Category (optional)"
        hint="Defaults to Tooling & Subscriptions if left blank."
      >
        <AccountSelect
          id="subscription-category"
          type="EXPENSE"
          value={categoryAccountCode}
          onChange={setCategoryAccountCode}
        />
      </FormField>
      <FormField id="subscription-money-account" label="Paid from">
        <MoneyAccountSelect
          id="subscription-money-account"
          value={moneyAccountId}
          onChange={setMoneyAccountId}
          required
        />
      </FormField>
      <FormField id="subscription-amount" label="Amount">
        <Input
          id="subscription-amount"
          inputMode="decimal"
          pattern={AMOUNT_PATTERN}
          placeholder="0.00"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
        />
      </FormField>
      <FormField id="subscription-date" label="Date" hint="Defaults to today if left blank.">
        <Input
          id="subscription-date"
          type="date"
          value={entryDate}
          onChange={(e) => setEntryDate(e.target.value)}
        />
      </FormField>
    </PostingFormShell>
  );
}

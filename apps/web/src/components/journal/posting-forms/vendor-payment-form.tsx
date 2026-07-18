import { useState, type FormEvent } from 'react';
import type { JournalEntryDto } from '@nfos/shared';
import { useRecordVendorPayment } from '@/query';
import { AccountSelect } from '../account-select.js';
import { MoneyAccountSelect } from '../money-account-select.js';
import { FormField } from '../form-field.js';
import { PostingFormShell } from '../posting-form-shell.js';
import { Input } from '@/components/ui/input.js';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

export function VendorPaymentForm({
  onPosted,
  onCancel,
}: {
  onPosted: (entry: JournalEntryDto) => void;
  onCancel: () => void;
}) {
  const [vendorName, setVendorName] = useState('');
  const [categoryAccountCode, setCategoryAccountCode] = useState('');
  const [amount, setAmount] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const mutation = useRecordVendorPayment();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      {
        vendorName,
        categoryAccountCode,
        amount,
        moneyAccountId,
        entryDate: entryDate || undefined,
      },
      { onSuccess: onPosted },
    );
  }

  return (
    <PostingFormShell
      title="Record a Vendor Payment"
      description="A one-off payment to a named vendor."
      error={mutation.error}
      isSubmitting={mutation.isPending}
      onSubmit={handleSubmit}
      onCancel={onCancel}
    >
      <FormField id="vendor-name" label="Vendor name">
        <Input
          id="vendor-name"
          value={vendorName}
          onChange={(e) => setVendorName(e.target.value)}
          required
        />
      </FormField>
      <FormField id="vendor-category" label="Category">
        <AccountSelect
          id="vendor-category"
          type="EXPENSE"
          value={categoryAccountCode}
          onChange={setCategoryAccountCode}
          required
        />
      </FormField>
      <FormField id="vendor-money-account" label="Paid from">
        <MoneyAccountSelect
          id="vendor-money-account"
          value={moneyAccountId}
          onChange={setMoneyAccountId}
          required
        />
      </FormField>
      <FormField id="vendor-amount" label="Amount">
        <Input
          id="vendor-amount"
          inputMode="decimal"
          pattern={AMOUNT_PATTERN}
          placeholder="0.00"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
        />
      </FormField>
      <FormField id="vendor-date" label="Date" hint="Defaults to today if left blank.">
        <Input
          id="vendor-date"
          type="date"
          value={entryDate}
          onChange={(e) => setEntryDate(e.target.value)}
        />
      </FormField>
    </PostingFormShell>
  );
}

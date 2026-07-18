import { useState, type FormEvent } from 'react';
import type { UseMutationResult } from '@tanstack/react-query';
import type { JournalEntryDto } from '@nfos/shared';
import type { FounderEquityActionInput } from '@/api/endpoints/journal.js';
import { useInvestCapital, useReturnCapital, useWithdrawProfit } from '@/query';
import { FounderSelect } from '../founder-select.js';
import { MoneyAccountSelect } from '../money-account-select.js';
import { FormField } from '../form-field.js';
import { PostingFormShell } from '../posting-form-shell.js';
import { Input } from '@/components/ui/input.js';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

/**
 * Capital Investment, Capital Return, and Profit Withdrawal all share one
 * identical input shape (`FounderEquityActionInput`) both in the Transaction
 * Engine's own schema and here — one form body serves all three, driven by
 * whichever mutation hook the caller passes in.
 */
function EquityActionForm({
  mutation,
  title,
  description,
  moneyAccountLabel,
  onPosted,
  onCancel,
}: {
  mutation: UseMutationResult<JournalEntryDto, unknown, FounderEquityActionInput>;
  title: string;
  description: string;
  moneyAccountLabel: string;
  onPosted: (entry: JournalEntryDto) => void;
  onCancel: () => void;
}) {
  const [founderId, setFounderId] = useState('');
  const [amount, setAmount] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [entryDate, setEntryDate] = useState('');

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      { founderId, amount, moneyAccountId, entryDate: entryDate || undefined },
      { onSuccess: onPosted },
    );
  }

  return (
    <PostingFormShell
      title={title}
      description={description}
      error={mutation.error}
      isSubmitting={mutation.isPending}
      onSubmit={handleSubmit}
      onCancel={onCancel}
    >
      <FormField id="equity-founder" label="Founder">
        <FounderSelect id="equity-founder" value={founderId} onChange={setFounderId} required />
      </FormField>
      <FormField id="equity-money-account" label={moneyAccountLabel}>
        <MoneyAccountSelect
          id="equity-money-account"
          value={moneyAccountId}
          onChange={setMoneyAccountId}
          required
        />
      </FormField>
      <FormField id="equity-amount" label="Amount">
        <Input
          id="equity-amount"
          inputMode="decimal"
          pattern={AMOUNT_PATTERN}
          placeholder="0.00"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          required
        />
      </FormField>
      <FormField id="equity-date" label="Date" hint="Defaults to today if left blank.">
        <Input
          id="equity-date"
          type="date"
          value={entryDate}
          onChange={(e) => setEntryDate(e.target.value)}
        />
      </FormField>
    </PostingFormShell>
  );
}

export function CapitalInvestmentForm(props: {
  onPosted: (entry: JournalEntryDto) => void;
  onCancel: () => void;
}) {
  const mutation = useInvestCapital();
  return (
    <EquityActionForm
      mutation={mutation}
      title="Invest Founder Capital"
      description="A founder puts personal money into the company."
      moneyAccountLabel="Invested into"
      {...props}
    />
  );
}

export function CapitalReturnForm(props: {
  onPosted: (entry: JournalEntryDto) => void;
  onCancel: () => void;
}) {
  const mutation = useReturnCapital();
  return (
    <EquityActionForm
      mutation={mutation}
      title="Return Founder Capital"
      description="Return a founder's invested capital (capped by policy)."
      moneyAccountLabel="Paid from"
      {...props}
    />
  );
}

export function ProfitWithdrawalForm(props: {
  onPosted: (entry: JournalEntryDto) => void;
  onCancel: () => void;
}) {
  const mutation = useWithdrawProfit();
  return (
    <EquityActionForm
      mutation={mutation}
      title="Withdraw Founder Profit"
      description="Pay out a founder's share of profit."
      moneyAccountLabel="Paid from"
      {...props}
    />
  );
}

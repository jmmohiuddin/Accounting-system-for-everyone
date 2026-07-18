import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { JournalEntryDto } from '@nfos/shared';
import { Button } from '@/components/ui/button.js';
import { cn } from '@/lib/utils.js';
import { useNotify } from '@/providers';
import {
  POSTABLE_ENTRY_TYPES,
  POSTABLE_ENTRY_TYPE_DESCRIPTIONS,
  POSTABLE_ENTRY_TYPE_LABELS,
  type PostableEntryType,
} from '@/lib/journal-entry-type.js';
import { ExpenseForm } from '@/components/journal/posting-forms/expense-form.js';
import { IncomeForm } from '@/components/journal/posting-forms/income-form.js';
import { TransferForm } from '@/components/journal/posting-forms/transfer-form.js';
import { AssetConversionForm } from '@/components/journal/posting-forms/asset-conversion-form.js';
import {
  CapitalInvestmentForm,
  CapitalReturnForm,
  ProfitWithdrawalForm,
} from '@/components/journal/posting-forms/equity-action-form.js';
import { SubscriptionPaymentForm } from '@/components/journal/posting-forms/subscription-payment-form.js';
import { VendorPaymentForm } from '@/components/journal/posting-forms/vendor-payment-form.js';
import { ClientPaymentForm } from '@/components/journal/posting-forms/client-payment-form.js';

const FORM_BY_KIND: Record<
  PostableEntryType,
  React.ComponentType<{ onPosted: (entry: JournalEntryDto) => void; onCancel: () => void }>
> = {
  expense: ExpenseForm,
  income: IncomeForm,
  transfer: TransferForm,
  'asset-conversion': AssetConversionForm,
  'capital-investment': CapitalInvestmentForm,
  'capital-return': CapitalReturnForm,
  'profit-withdrawal': ProfitWithdrawalForm,
  'subscription-payment': SubscriptionPaymentForm,
  'vendor-payment': VendorPaymentForm,
  'client-payment': ClientPaymentForm,
};

/**
 * Every posting action the backend supports, in one place: pick a kind,
 * fill its form, submit. No form here computes or validates a business
 * rule itself — each one only collects fields and calls the matching
 * mutation hook (query/hooks/use-journal.ts), and the backend's own
 * response (accepted, or a rejection with a plain-language reason) is the
 * only source of truth rendered back to the founder.
 */
export function JournalNewEntryPage() {
  const [kind, setKind] = useState<PostableEntryType | null>(null);
  const navigate = useNavigate();
  const notify = useNotify();

  function handlePosted(entry: JournalEntryDto) {
    notify.notifySuccess('Entry posted', `${entry.referenceNumber} was recorded.`);
    navigate(`/journal/${entry.id}`);
  }

  const FormComponent = kind ? FORM_BY_KIND[kind] : null;

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">New Entry</h1>
        <p className="text-sm text-muted-foreground">Choose what kind of entry you're posting.</p>
      </div>

      <div aria-label="Entry type" className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {POSTABLE_ENTRY_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            aria-pressed={kind === type}
            onClick={() => setKind(type)}
            className={cn(
              'rounded-lg border p-3 text-left text-sm transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
              kind === type ? 'border-primary bg-accent' : 'border-border hover:bg-accent/50',
            )}
          >
            <span className="font-medium text-foreground">{POSTABLE_ENTRY_TYPE_LABELS[type]}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {POSTABLE_ENTRY_TYPE_DESCRIPTIONS[type]}
            </span>
          </button>
        ))}
      </div>

      {FormComponent && <FormComponent onPosted={handlePosted} onCancel={() => setKind(null)} />}

      {!FormComponent && (
        <Button variant="outline" onClick={() => navigate('/journal')}>
          Back to Journal
        </Button>
      )}
    </div>
  );
}

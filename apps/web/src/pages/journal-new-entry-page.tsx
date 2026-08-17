import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { JournalEntryDto } from '@nfos/shared';
import { Button } from '@/components/ui/button.js';
import { useIsSimpleMode } from '@/components/learning';
import { EntryConfirmation } from '@/components/journal/entry-confirmation.js';
import { ActionPicker } from '@/components/journal/action-picker.js';
import {
  MANUAL_ENTRY_ACTION,
  recordActionGroups,
  type RecordActionValue,
} from '@/components/journal/record-actions.js';
import {
  REGISTER_ACTION_COMPONENTS,
  type RegisterActionType,
} from '@/components/journal/register-actions.js';
import { type PostableEntryType } from '@/lib/journal-entry-type.js';
import { ExpenseForm } from '@/components/journal/posting-forms/expense-form.js';
import { IncomeForm } from '@/components/journal/posting-forms/income-form.js';
import { TransferForm } from '@/components/journal/posting-forms/transfer-form.js';
import {
  CapitalInvestmentForm,
  CapitalReturnForm,
  ProfitWithdrawalForm,
} from '@/components/journal/posting-forms/equity-action-form.js';
import { VendorPaymentForm } from '@/components/journal/posting-forms/vendor-payment-form.js';
import { ClientPaymentForm } from '@/components/journal/posting-forms/client-payment-form.js';
import { ManualEntryForm } from '@/components/journal/posting-forms/manual-entry-form.js';

const FORM_BY_KIND: Record<
  PostableEntryType,
  React.ComponentType<{ onPosted: (entry: JournalEntryDto) => void; onCancel: () => void }>
> = {
  expense: ExpenseForm,
  income: IncomeForm,
  transfer: TransferForm,
  'capital-investment': CapitalInvestmentForm,
  'capital-return': CapitalReturnForm,
  'profit-withdrawal': ProfitWithdrawalForm,
  'vendor-payment': VendorPaymentForm,
  'client-payment': ClientPaymentForm,
};

function isRegisterAction(kind: RecordActionValue): kind is RegisterActionType {
  return kind in REGISTER_ACTION_COMPONENTS;
}

function isManualEntry(kind: RecordActionValue): kind is typeof MANUAL_ENTRY_ACTION {
  return kind === MANUAL_ENTRY_ACTION;
}

/**
 * The Record flow, all three of its screens (PRD screens 2–4): pick what
 * happened, fill its form, read what it did.
 *
 * No form here computes or validates a business rule itself — each one only
 * collects fields and calls the matching mutation hook, and the backend's own
 * response (accepted, or a rejection with a plain-language reason) is the only
 * source of truth rendered back to the founder.
 *
 * The third state is what replaced the original behaviour on success — a toast
 * quoting a reference number, then a redirect to the accountant-facing view of
 * the entry (FR-32, audit AUD-32). Someone recording their first expense now
 * gets a sentence about their own money instead of a table of debits and
 * credits; that table is still one clearly-labelled click away, from inside the
 * confirmation.
 *
 * The first state is `ActionPicker` (§6.3). What was here before was an inline
 * grid of `aria-pressed` toggle buttons labelled with the ledger's own type
 * names — "Capital Return", "Profit Withdrawal" — with no grouping, no search
 * and no keyboard model. See `action-picker.tsx` for why each of those
 * mattered; the wording lives in `record-actions.ts`.
 *
 * ── Two kinds of action, one flow (FR-30) ────────────────────────────────
 *
 * Eight actions post through `/journal/*` directly. Five run through a register
 * that owns its own engine and its own form — an invoice, a bill, an asset
 * (`register-actions.tsx`). The picker does not distinguish them, and neither
 * does this page beyond choosing which component to mount: the difference is
 * about where an engine happens to live, not about what the founder just did.
 *
 * ── The fourteenth: Manual Entry (FR-40) ─────────────────────────────────
 *
 * One more, and it is genuinely a third kind. `ManualEntryForm` posts lines
 * the accountant wrote to `/journal/manual-entry` — the only path in the
 * product that is not a fixed shape. It is offered in Accounting mode only,
 * because its form is a grid of debits and credits and both words are Tier 1
 * (§13.3) with no honest Simple paraphrase; `record-actions.ts` drops the
 * group rather than rewording it. Everything else about it is the same: same
 * props, same confirmation, same "record another".
 */
export function JournalNewEntryPage() {
  const [kind, setKind] = useState<RecordActionValue | null>(null);
  const [postedEntryId, setPostedEntryId] = useState<string | null>(null);
  const navigate = useNavigate();
  const isSimple = useIsSimpleMode();

  const groups = useMemo(() => recordActionGroups(isSimple), [isSimple]);

  function handlePosted(entry: JournalEntryDto) {
    // Deliberately no success toast: the confirmation IS the
    // acknowledgement, and a toast on top of it would say the same thing
    // twice — once in the system's vocabulary, once in the founder's.
    setPostedEntryId(entry.id);
  }

  if (postedEntryId) {
    return (
      <div className="space-y-6 p-6">
        <EntryConfirmation
          entryId={postedEntryId}
          /*
           * FR-35 — repeat what you just did, in one tap. The confirmation is
           * the only place in the product that knows what the reader was doing,
           * and "another one of these" is overwhelmingly the next thing when
           * someone sits down with a day's receipts. It returns to the SAME
           * form; the second action clears the choice and goes back to the
           * picker.
           */
          onDone={() => setPostedEntryId(null)}
          doneLabel={isSimple ? 'Record another like this' : 'Record another of these'}
          onRecordSomethingElse={() => {
            setPostedEntryId(null);
            setKind(null);
          }}
        />
      </div>
    );
  }

  // Three kinds of action now, not two. The manual entry (FR-40) is neither
  // a fixed-shape `/journal/*` form nor a register: it posts through
  // `/journal/manual-entry` with lines the accountant wrote, so it has no
  // entry in `FORM_BY_KIND` (whose key type is the fixed-shape list) and
  // none in `REGISTER_ACTION_COMPONENTS`. Same props as the eight, so the
  // page treats it identically once mounted.
  const FormComponent =
    kind && !isRegisterAction(kind) && !isManualEntry(kind) ? FORM_BY_KIND[kind] : null;
  const RegisterComponent =
    kind && isRegisterAction(kind) ? REGISTER_ACTION_COMPONENTS[kind] : null;
  const showManualEntry = kind !== null && isManualEntry(kind);

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">
          {isSimple ? 'Record something' : 'New Entry'}
        </h1>
        <p className="text-sm text-muted-foreground">
          {isSimple
            ? 'Find what just happened. You can search if you do not see it.'
            : "Choose what kind of entry you're posting."}
        </p>
      </div>

      <ActionPicker
        label={isSimple ? 'What happened?' : 'Entry type'}
        groups={groups}
        value={kind}
        onValueChange={setKind}
        searchLabel={isSimple ? 'Search for what happened' : 'Search entry types'}
      />

      {FormComponent && <FormComponent onPosted={handlePosted} onCancel={() => setKind(null)} />}

      {showManualEntry && (
        <ManualEntryForm onPosted={handlePosted} onCancel={() => setKind(null)} />
      )}

      {RegisterComponent && (
        <RegisterComponent
          onPosted={(journalEntryId) => {
            // A register that hands its entry id back ends on the Consequence
            // Panel like everything else. One that does not yet (see
            // `register-actions.tsx`) has still posted — it simply cannot be
            // explained from here, so the flow returns to the picker rather
            // than inventing a confirmation it has no data for.
            if (journalEntryId) setPostedEntryId(journalEntryId);
            else setKind(null);
          }}
          onCancel={() => setKind(null)}
        />
      )}

      {!FormComponent && !RegisterComponent && !showManualEntry && (
        <Button variant="outline" onClick={() => navigate('/journal')}>
          {isSimple ? 'Back to what you have recorded' : 'Back to Journal'}
        </Button>
      )}
    </div>
  );
}

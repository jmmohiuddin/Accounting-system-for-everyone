import { useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Inbox } from 'lucide-react';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.js';
import { Select } from '@/components/ui/select.js';
import { EmptyNote } from '@/components/ui/empty-note.js';
import { useIsSimpleMode } from '@/components/learning';
import { useBills, useClients, useCreateLoan, useDeals, useInvoices, useVendors } from '@/query';
import { formatMoney } from '@/lib/format-money.js';
import { CreateInvoiceDialog } from '@/components/clients/create-invoice-dialog.js';
import { RecordReceiptDialog } from '@/components/clients/record-receipt-dialog.js';
import { CreateBillDialog } from '@/components/vendors/create-bill-dialog.js';
import { RecordPaymentDialog } from '@/components/vendors/record-payment-dialog.js';
import { CreateAssetDialog } from '@/components/assets/create-asset-dialog.js';
import { FormField } from './form-field.js';
import { MoneyAccountSelect } from './money-account-select.js';
import { PostingFormShell } from './posting-form-shell.js';
import { VendorSelect } from './vendor-select.js';

/**
 * The half of FR-30's catalogue whose engines already exist.
 *
 * Selling on credit, taking a customer's payment, accepting a bill, paying a
 * bill and buying equipment are all backed by working, tested services and
 * routes. They were simply absent from the Record flow: the only way to reach
 * any of them was to find the right customer, vendor or asset first and open a
 * dialog buried on that page. FR-30 exists because that is the wrong order —
 * a founder knows *what happened*, not which register owns it.
 *
 * ── Why this routes at the registers' own dialogs ────────────────────────
 *
 * Each of these actions already has a form: `CreateBillDialog`,
 * `RecordReceiptDialog` and the rest, owned by the modules that own the
 * engines. Re-implementing their fields here would double every future
 * change to a VAT rule, a due-date default or a required field, and the two
 * copies would drift — which on a bill's due date is a wrong figure, not a
 * cosmetic difference. So this file adds only what the Record flow is missing:
 * **the question the register never has to ask**, because it already knows the
 * answer from the page it was opened on. Which supplier. Which bill. Which
 * customer's deal.
 *
 * ── The confirmation seam (FR-32) ────────────────────────────────────────
 *
 * `RecordReceiptDialog` takes `onPosted(journalEntryId)`, so taking a
 * customer's payment through this flow ends on the Consequence Panel like
 * every other action. The other four dialogs have no such prop yet, so they
 * end on their own toast and this returns to the picker. That is a one-prop
 * change in each dialog, not a redesign — `RecordReceiptDialog` is the worked
 * example. The list of which ones need it is in this workstream's report; the
 * dialogs belong to other modules.
 */

export type RegisterActionType =
  'invoice' | 'invoice-receipt' | 'bill' | 'bill-payment' | 'equipment' | 'loan-drawdown';

export interface RegisterActionProps {
  /**
   * The posted entry's id, so the Record flow can explain what it did.
   * `null` when the register's dialog has no seam to hand one back yet — the
   * entry is posted either way; only the explanation is missing.
   */
  onPosted: (journalEntryId: string | null) => void;
  onCancel: () => void;
}

/**
 * The "which one?" step. Deliberately the same shape as `PostingFormShell` so
 * the Record flow does not visibly change character between an action that
 * posts directly and one that runs through a register.
 */
function ChooserCard({
  title,
  description,
  onCancel,
  onContinue,
  continueDisabled,
  continueLabel = 'Continue',
  children,
}: {
  title: string;
  description: string;
  onCancel: () => void;
  onContinue: () => void;
  continueDisabled: boolean;
  continueLabel?: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
      <CardFooter className="gap-2">
        <Button type="button" onClick={onContinue} disabled={continueDisabled}>
          {continueLabel}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </CardFooter>
    </Card>
  );
}

/**
 * §11.3, and the reason it matters more here than anywhere else: "you have no
 * unpaid bills" and "this screen is broken" look identical if the select is
 * simply empty. Every one of these carries the way out — you cannot pay a bill
 * you have not recorded, so the honest next step is to go and record one.
 */
function NothingToPick({
  title,
  description,
  actionLabel,
  to,
  onCancel,
}: {
  title: string;
  description: string;
  actionLabel: string;
  to: string;
  onCancel: () => void;
}) {
  const navigate = useNavigate();
  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <EmptyNote
          icon={Inbox}
          title={title}
          description={description}
          actionLabel={actionLabel}
          onAction={() => navigate(to)}
        />
        <Button type="button" variant="outline" onClick={onCancel}>
          Back
        </Button>
      </CardContent>
    </Card>
  );
}

/** Sold something on credit — the invoice, not the money (FR-30). */
export function InvoiceCreateAction({ onPosted, onCancel }: RegisterActionProps) {
  const isSimple = useIsSimpleMode();
  const { data: clients } = useClients(false);
  const [clientId, setClientId] = useState('');
  const { data: deals } = useDeals(clientId ? { clientId } : {});
  const [dealId, setDealId] = useState('');
  const [open, setOpen] = useState(false);

  const options = clients ?? [];
  if (options.length === 0) {
    return (
      <NothingToPick
        title="No customers on file yet"
        description="An invoice belongs to a customer, so add the customer first and this will be here waiting."
        actionLabel="Add a customer"
        to="/clients"
        onCancel={onCancel}
      />
    );
  }

  const dealOptions = (deals ?? []).filter((deal) => !deal.archivedAt);

  return (
    <>
      <ChooserCard
        title={isSimple ? 'Who did you sell to?' : 'New invoice'}
        description={
          isSimple
            ? 'Pick the customer and the piece of work this is for. The next step asks what you sold and for how much.'
            : 'Select the client and deal this invoice belongs to.'
        }
        onCancel={onCancel}
        onContinue={() => setOpen(true)}
        continueDisabled={!clientId || !dealId}
      >
        <FormField id="record-invoice-client" label={isSimple ? 'Customer' : 'Client'}>
          <Select
            id="record-invoice-client"
            value={clientId}
            onChange={(event) => {
              setClientId(event.target.value);
              // The deal list is scoped to the client, so a stale selection
              // here would submit one customer's invoice against another's
              // work.
              setDealId('');
            }}
          >
            <option value="" disabled>
              Select a customer…
            </option>
            {options.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </Select>
        </FormField>

        <FormField
          id="record-invoice-deal"
          label={isSimple ? 'What work is it for?' : 'Deal'}
          hint={clientId ? undefined : 'Pick the customer first.'}
        >
          <Select
            id="record-invoice-deal"
            value={dealId}
            onChange={(event) => setDealId(event.target.value)}
            disabled={!clientId}
          >
            <option value="" disabled>
              {clientId && dealOptions.length === 0 ? 'No work recorded yet' : 'Select…'}
            </option>
            {dealOptions.map((deal) => (
              <option key={deal.id} value={deal.id}>
                {deal.title}
              </option>
            ))}
          </Select>
        </FormField>
      </ChooserCard>

      {open && clientId && dealId && (
        <CreateInvoiceDialog
          clientId={clientId}
          dealId={dealId}
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) onPosted(null);
          }}
        />
      )}
    </>
  );
}

/** A customer settled an invoice — the only one of these that already ends on
 * the Consequence Panel, because its dialog has the `onPosted` seam. */
export function InvoiceReceiptAction({ onPosted, onCancel }: RegisterActionProps) {
  const isSimple = useIsSimpleMode();
  const { data: invoices } = useInvoices({});
  const { data: clients } = useClients(true);
  const [invoiceId, setInvoiceId] = useState('');
  const [open, setOpen] = useState(false);

  const clientName = new Map((clients ?? []).map((client) => [client.id, client.name]));
  // `status` is the backend's own answer, not a comparison done here.
  const outstanding = (invoices ?? []).filter(
    (invoice) => invoice.status !== 'PAID' && !invoice.archivedAt,
  );

  if (outstanding.length === 0) {
    return (
      <NothingToPick
        title="Nothing is waiting to be paid"
        description="Every invoice you have raised is settled. When one is outstanding it will be listed here."
        actionLabel="See your invoices"
        to="/clients"
        onCancel={onCancel}
      />
    );
  }

  const chosen = outstanding.find((invoice) => invoice.id === invoiceId);

  return (
    <>
      <ChooserCard
        title={isSimple ? 'Which invoice were you paid for?' : 'Record a receipt'}
        description={
          isSimple
            ? 'This is money arriving against something you already recorded — not a second sale.'
            : 'Select the outstanding invoice this receipt settles.'
        }
        onCancel={onCancel}
        onContinue={() => setOpen(true)}
        continueDisabled={!chosen}
      >
        <FormField id="record-receipt-invoice" label={isSimple ? 'Invoice' : 'Outstanding invoice'}>
          <Select
            id="record-receipt-invoice"
            value={invoiceId}
            onChange={(event) => setInvoiceId(event.target.value)}
          >
            <option value="" disabled>
              Select an invoice…
            </option>
            {outstanding.map((invoice) => (
              <option key={invoice.id} value={invoice.id}>
                {invoice.invoiceNumber} · {clientName.get(invoice.clientId) ?? 'Unknown customer'} ·{' '}
                {formatMoney(invoice.outstandingAmount)} still owed
              </option>
            ))}
          </Select>
        </FormField>
      </ChooserCard>

      {open && chosen && (
        <RecordReceiptDialog
          invoiceId={chosen.id}
          outstandingAmount={chosen.outstandingAmount}
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) onCancel();
          }}
          onPosted={(journalEntryId) => {
            setOpen(false);
            onPosted(journalEntryId);
          }}
        />
      )}
    </>
  );
}

/** A bill arrived — the cost counts now, the payment comes later. */
export function BillCreateAction({ onPosted, onCancel }: RegisterActionProps) {
  const isSimple = useIsSimpleMode();
  const { data: vendors } = useVendors(false);
  const [vendorId, setVendorId] = useState('');
  const [open, setOpen] = useState(false);

  if ((vendors ?? []).length === 0) {
    return (
      <NothingToPick
        title="No suppliers on file yet"
        description="A bill belongs to a supplier, so add the supplier first and this will be here waiting."
        actionLabel="Add a supplier"
        to="/vendors"
        onCancel={onCancel}
      />
    );
  }

  return (
    <>
      <ChooserCard
        title={isSimple ? 'Who sent you the bill?' : 'New bill'}
        description={
          isSimple
            ? 'The next step asks what it was for and when it is due. Recording it does not move any money yet.'
            : 'Select the vendor this bill came from.'
        }
        onCancel={onCancel}
        onContinue={() => setOpen(true)}
        continueDisabled={!vendorId}
      >
        <FormField id="record-bill-vendor" label={isSimple ? 'Supplier' : 'Vendor'}>
          <VendorSelect
            id="record-bill-vendor"
            value={vendorId}
            onChange={setVendorId}
            placeholder="Select a supplier…"
          />
        </FormField>
      </ChooserCard>

      {open && vendorId && (
        <CreateBillDialog
          vendorId={vendorId}
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) onPosted(null);
          }}
        />
      )}
    </>
  );
}

/** Paid a bill that was already on the books. */
export function BillPaymentAction({ onPosted, onCancel }: RegisterActionProps) {
  const isSimple = useIsSimpleMode();
  const { data: bills } = useBills({});
  const { data: vendors } = useVendors(true);
  const [billId, setBillId] = useState('');
  const [open, setOpen] = useState(false);

  const vendorName = new Map((vendors ?? []).map((vendor) => [vendor.id, vendor.name]));
  const outstanding = (bills ?? []).filter((bill) => bill.status !== 'PAID' && !bill.archivedAt);

  if (outstanding.length === 0) {
    return (
      <NothingToPick
        title="You have no bills waiting to be paid"
        description="Bills you have accepted but not yet paid are listed here. Record the bill first, then pay it."
        actionLabel="See your bills"
        to="/vendors"
        onCancel={onCancel}
      />
    );
  }

  const chosen = outstanding.find((bill) => bill.id === billId);

  return (
    <>
      <ChooserCard
        title={isSimple ? 'Which bill did you pay?' : 'Record a payment'}
        description={
          isSimple
            ? 'This is the money leaving. The cost itself was already counted when you recorded the bill.'
            : 'Select the outstanding bill this payment settles.'
        }
        onCancel={onCancel}
        onContinue={() => setOpen(true)}
        continueDisabled={!chosen}
      >
        <FormField id="record-payment-bill" label={isSimple ? 'Bill' : 'Outstanding bill'}>
          <Select
            id="record-payment-bill"
            value={billId}
            onChange={(event) => setBillId(event.target.value)}
          >
            <option value="" disabled>
              Select a bill…
            </option>
            {outstanding.map((bill) => (
              <option key={bill.id} value={bill.id}>
                {bill.billNumber} · {vendorName.get(bill.vendorId) ?? 'Unknown supplier'} ·{' '}
                {formatMoney(bill.outstandingAmount)} still owed
              </option>
            ))}
          </Select>
        </FormField>
      </ChooserCard>

      {open && chosen && (
        <RecordPaymentDialog
          billId={chosen.id}
          outstandingAmount={chosen.outstandingAmount}
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) onPosted(null);
          }}
        />
      )}
    </>
  );
}

/**
 * Bought equipment. No "which one?" step — the thing being bought is what the
 * dialog itself asks for, so this opens straight into it rather than putting an
 * empty card in front of it for symmetry's sake.
 */
export function EquipmentPurchaseAction({ onPosted }: RegisterActionProps) {
  return (
    <CreateAssetDialog
      open
      onOpenChange={(next) => {
        if (!next) onPosted(null);
      }}
    />
  );
}

/**
 * Borrowed money — FR-30's "I lent/borrowed", the half of it that has an
 * engine.
 *
 * `POST /loans` records the loan, brings the money into a Money Location and
 * generates the whole repayment schedule in one transaction (FR-134), and it
 * hands back `drawdownJournalEntryId` — so unlike four of the five actions
 * above, this one ends on the Consequence Panel.
 *
 * ── Why this is a form and not a hand-off ────────────────────────────────
 *
 * Every other action in this file routes at a dialog its own module exports.
 * The loan register has no such dialog: its form is `CreateLoanForm`, a
 * private component inside `pages/loans-page.tsx`. This is therefore the one
 * place where re-implementing the fields was the only way to serve FR-30
 * without editing another module's page, and the duplication is real and is
 * reported rather than hidden. The unblock is one line — export the form from
 * the loans register and delete the fields below.
 *
 * It also could not simply link to `/loans`: that register refuses to render
 * in Simple mode at all (see the header of `loans-page.tsx`), so sending a
 * Simple-mode reader there would answer "what happened?" with a locked door.
 *
 * ── What is NOT here ─────────────────────────────────────────────────────
 *
 * The *lending* half. FR-30 says "lent/borrowed"; there is no engine for the
 * business lending money out — no note-receivable service, no route — and
 * FR-37 forbids offering an action that cannot post. The card says "borrowed"
 * and means it; "lent" is in `keywords` only so a reader who types it lands
 * somewhere true rather than nowhere.
 */
export function LoanDrawdownAction({ onPosted, onCancel }: RegisterActionProps) {
  const isSimple = useIsSimpleMode();
  const create = useCreateLoan();

  const [lenderName, setLenderName] = useState('');
  const [principal, setPrincipal] = useState('');
  const [interestRate, setInterestRate] = useState('');
  const [startDate, setStartDate] = useState('');
  const [termMonths, setTermMonths] = useState('12');
  const [moneyAccountId, setMoneyAccountId] = useState('');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    create.mutate(
      {
        lenderName,
        principal,
        interestRate,
        startDate,
        termMonths: Number(termMonths),
        moneyAccountId,
      },
      // F-11: the schedule, the split and every figure derived from the rate
      // are the engine's answer. This reads back only the id of what it made.
      { onSuccess: (loan) => onPosted(loan.drawdownJournalEntryId) },
    );
  }

  return (
    <PostingFormShell
      title={isSimple ? 'Who lent you the money?' : 'Loan drawdown'}
      description={
        isSimple
          ? 'The money arrives now and you owe all of it back. Saving this also works out what you owe each month, so you never have to.'
          : 'Records the loan, brings the money in and generates the full repayment schedule.'
      }
      error={create.error}
      isSubmitting={create.isPending}
      onSubmit={submit}
      onCancel={onCancel}
    >
      <FormField id="record-loan-lender" label={isSimple ? 'Who lent it to you' : 'Lender'}>
        <Input
          id="record-loan-lender"
          required
          value={lenderName}
          onChange={(event) => setLenderName(event.target.value)}
          placeholder="City Bank"
        />
      </FormField>

      <FormField
        id="record-loan-principal"
        label={isSimple ? 'How much you borrowed' : 'Principal'}
      >
        <Input
          id="record-loan-principal"
          required
          inputMode="decimal"
          value={principal}
          onChange={(event) => setPrincipal(event.target.value)}
          placeholder="500000.00"
        />
      </FormField>

      {/*
        The rate is a decimal fraction because that is what the API takes, and
        it takes a string because a rate multiplies money and so inherits
        money's no-float rule. Converting a typed "12" to "0.12" here would be
        this component doing arithmetic on a figure the ledger will derive
        interest from, which F-11 forbids — so the field asks for the shape the
        engine wants and the hint explains it, exactly as the loans register
        does. That the founder is asked for 0.12 rather than 12% is an API
        gap, and it is reported as one.
      */}
      <FormField
        id="record-loan-rate"
        label={isSimple ? 'Yearly interest rate' : 'Annual rate, as a decimal fraction'}
        hint="0.12 is 12% a year. Up to six places."
      >
        <Input
          id="record-loan-rate"
          required
          inputMode="decimal"
          value={interestRate}
          onChange={(event) => setInterestRate(event.target.value)}
          placeholder="0.12"
        />
      </FormField>

      <FormField id="record-loan-start" label={isSimple ? 'When the loan started' : 'Start date'}>
        <Input
          id="record-loan-start"
          required
          type="date"
          value={startDate}
          onChange={(event) => setStartDate(event.target.value)}
        />
      </FormField>

      <FormField
        id="record-loan-term"
        label={isSimple ? 'How many months you have to pay it back' : 'Term, in months'}
      >
        <Input
          id="record-loan-term"
          required
          inputMode="numeric"
          value={termMonths}
          onChange={(event) => setTermMonths(event.target.value)}
        />
      </FormField>

      <FormField
        id="record-loan-money-account"
        label={isSimple ? 'Where the money landed' : 'Money Location'}
      >
        <MoneyAccountSelect
          id="record-loan-money-account"
          required
          value={moneyAccountId}
          onChange={setMoneyAccountId}
          placeholder={isSimple ? 'Choose where it landed…' : 'Select a Money Location…'}
        />
      </FormField>
    </PostingFormShell>
  );
}

export const REGISTER_ACTION_COMPONENTS: Record<
  RegisterActionType,
  (props: RegisterActionProps) => ReactNode
> = {
  invoice: InvoiceCreateAction,
  'invoice-receipt': InvoiceReceiptAction,
  bill: BillCreateAction,
  'bill-payment': BillPaymentAction,
  equipment: EquipmentPurchaseAction,
  'loan-drawdown': LoanDrawdownAction,
};

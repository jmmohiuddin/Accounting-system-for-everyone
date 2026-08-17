import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type {
  AccountSummaryDto,
  AccountType,
  CashFlowClass,
  IncomeStatementClass,
  LiquidityClass,
} from '@nfos/shared';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Select } from '@/components/ui/select.js';
import { ApiError } from '@/api';
import { useCreateAccount, useNextAccountCode, useUpdateAccount } from '@/query';
import { useNotify } from '@/providers';
import { ACCOUNT_TYPE_LABEL, ACCOUNT_TYPES } from '@/lib/account-type.js';
import {
  CASH_FLOW_CLASSES,
  CASH_FLOW_CLASS_LABEL,
  CLASSIFICATION_STATEMENT,
  INCOME_STATEMENT_CLASSES,
  INCOME_STATEMENT_CLASS_LABEL,
  LIQUIDITY_CLASSES,
  LIQUIDITY_CLASS_LABEL,
} from './classification.js';

/**
 * Add or change an account (FR-10, FR-13, FR-14).
 *
 * One component for both, because they are the same eight fields and the
 * differences between them are worth stating in one place rather than
 * diverging across two files:
 *
 * - **Type is chosen once and never changed.** The backend does not accept
 *   it on a PATCH, and the reason is in the route's own description:
 *   changing it flips the account's normal balance and would silently
 *   restate the sign of every figure ever derived from it. On edit the type
 *   is shown as a fact with that reason beside it, not as a dead select.
 * - **An empty classification means different things.** On create the
 *   backend fills a missing classification from the type's default, so the
 *   blank option reads "Use the default for this type". On edit a blank is
 *   sent as an explicit `null` and clears the field, so the same option
 *   reads "Not classified". Wording the two identically would make one of
 *   them a lie.
 *
 * F-11 holds throughout: this form collects and renders, it never judges.
 * The service owns every rule — a code already in use, a parent of the
 * wrong type, a loop in the hierarchy, a contra account with no companion —
 * and its exact sentence is what appears when one is broken.
 */

type ClassificationKey = 'liquidityClass' | 'incomeStatementClass' | 'cashFlowClass';

const CLASSIFICATION_FIELDS: {
  key: ClassificationKey;
  label: string;
  options: readonly string[];
  optionLabel: Record<string, string>;
}[] = [
  {
    key: 'liquidityClass',
    label: 'Balance Sheet section',
    options: LIQUIDITY_CLASSES,
    optionLabel: LIQUIDITY_CLASS_LABEL,
  },
  {
    key: 'incomeStatementClass',
    label: 'Income Statement section',
    options: INCOME_STATEMENT_CLASSES,
    optionLabel: INCOME_STATEMENT_CLASS_LABEL,
  },
  {
    key: 'cashFlowClass',
    label: 'Cash Flow Statement section',
    options: CASH_FLOW_CLASSES,
    optionLabel: CASH_FLOW_CLASS_LABEL,
  },
];

interface FormState {
  type: AccountType | '';
  code: string;
  name: string;
  parentAccountId: string;
  isContra: boolean;
  contraOfAccountId: string;
  liquidityClass: string;
  incomeStatementClass: string;
  cashFlowClass: string;
}

function initialState(account: AccountSummaryDto | null): FormState {
  return {
    type: account?.type ?? '',
    code: account?.code ?? '',
    name: account?.name ?? '',
    parentAccountId: account?.parentAccountId ?? '',
    isContra: account?.isContra ?? false,
    contraOfAccountId: account?.contraOfAccountId ?? '',
    liquidityClass: account?.liquidityClass ?? '',
    incomeStatementClass: account?.incomeStatementClass ?? '',
    cashFlowClass: account?.cashFlowClass ?? '',
  };
}

/** A labelled field with its hint and its error wired to the control (A-11,
 * F-03, F-04). Local to this dialog rather than shared: the Record flow's
 * `FormField` does the same job for the posting forms, and the two screens
 * are owned by different workstreams right now. */
function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

export interface AccountFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null to add a new account, an account to change an existing one. */
  account: AccountSummaryDto | null;
  /** The whole chart — the source for the parent and companion pickers. */
  accounts: AccountSummaryDto[];
}

export function AccountFormDialog({
  open,
  onOpenChange,
  account,
  accounts,
}: AccountFormDialogProps) {
  const isEdit = account !== null;
  const [form, setForm] = useState<FormState>(() => initialState(account));
  /** Whether the user has taken the code field over from the suggestion.
   * Tracked rather than inferred from emptiness, so clearing the field to
   * retype does not immediately refill it under the cursor. */
  const [codeTouched, setCodeTouched] = useState(isEdit);
  const createMutation = useCreateAccount();
  const updateMutation = useUpdateAccount();
  const mutation = isEdit ? updateMutation : createMutation;
  const notify = useNotify();

  // FR-10: the next free code comes from the server, always. The stepping
  // (by 10, within this type's block, counting archived codes as taken)
  // lives in one place and a second implementation here would drift the
  // first time a business renumbered its chart.
  const suggestion = useNextAccountCode(isEdit ? '' : form.type);

  useEffect(() => {
    if (!open) return;
    setForm(initialState(account));
    setCodeTouched(account !== null);
    createMutation.reset();
    updateMutation.reset();
    // Re-seeding is keyed on the dialog opening and on which account it
    // opened for. The two mutations are deliberately not dependencies: they
    // are stable across renders and listing them would re-seed the form
    // under the reader's cursor every time one changed state.
  }, [open, account]);

  useEffect(() => {
    if (isEdit || codeTouched || !suggestion.data) return;
    setForm((current) => ({ ...current, code: suggestion.data.code }));
  }, [isEdit, codeTouched, suggestion.data]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  /** Same type, not itself, not retired — the three the service will accept
   * as a parent. Offering the rest and letting the backend refuse would be
   * F-11 read as a suicide pact: this is which records exist, not whether
   * the combination is legal. */
  const parentCandidates = accounts.filter(
    (a) => a.type === form.type && a.id !== account?.id && a.archivedAt === null,
  );
  const companionCandidates = accounts.filter((a) => a.id !== account?.id && a.archivedAt === null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const classification = {
      liquidityClass: (form.liquidityClass || null) as LiquidityClass | null,
      incomeStatementClass: (form.incomeStatementClass || null) as IncomeStatementClass | null,
      cashFlowClass: (form.cashFlowClass || null) as CashFlowClass | null,
      parentAccountId: form.parentAccountId || null,
      isContra: form.isContra,
      contraOfAccountId: form.isContra ? form.contraOfAccountId || null : null,
    };

    if (isEdit) {
      updateMutation.mutate(
        { id: account.id, input: { code: form.code, name: form.name, ...classification } },
        {
          onSuccess: (saved) => {
            notify.notifySuccess('Account saved', `${saved.code} ${saved.name} is up to date.`);
            onOpenChange(false);
          },
        },
      );
      return;
    }

    createMutation.mutate(
      {
        ...(form.code ? { code: form.code } : {}),
        name: form.name,
        type: form.type as AccountType,
        ...classification,
      },
      {
        onSuccess: (saved) => {
          notify.notifySuccess(
            'Account added',
            `${saved.code} ${saved.name} is now part of the Chart of Accounts.`,
          );
          onOpenChange(false);
        },
      },
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) mutation.reset();
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>{isEdit ? 'Change this account' : 'Add an account'}</DialogTitle>
            <DialogDescription>
              {isEdit
                ? 'Renaming and renumbering are safe at any time — the engine finds an account by the role it holds, never by its code.'
                : 'A new account joins the Chart of Accounts immediately and can be posted to straight away.'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            {isEdit ? (
              <div className="space-y-1.5">
                <p className="text-sm font-medium text-foreground">Account type</p>
                <p className="text-sm text-foreground">{ACCOUNT_TYPE_LABEL[account.type]}</p>
                <p className="text-xs text-muted-foreground">
                  Type is fixed once an account exists. Changing it would flip the account&apos;s
                  normal balance and restate the sign of every figure ever derived from it.
                </p>
              </div>
            ) : (
              <Field
                id="account-type"
                label="Account type"
                hint="Decides the account's normal balance and the block its code comes from."
              >
                <Select
                  id="account-type"
                  aria-describedby="account-type-hint"
                  value={form.type}
                  onChange={(e) => set('type', e.target.value as AccountType | '')}
                  required
                >
                  <option value="">Choose a type…</option>
                  {ACCOUNT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {ACCOUNT_TYPE_LABEL[t]}
                    </option>
                  ))}
                </Select>
              </Field>
            )}

            <Field
              id="account-code"
              label="Code"
              hint={
                isEdit
                  ? 'Any unused code. Renumbering is safe — nothing in the engine addresses an account by its code.'
                  : 'Suggested by the app from this type’s block. Any unused code is accepted.'
              }
            >
              <Input
                id="account-code"
                aria-describedby="account-code-hint"
                value={form.code}
                onChange={(e) => {
                  setCodeTouched(true);
                  set('code', e.target.value);
                }}
                maxLength={10}
                placeholder="6210"
                required={isEdit}
              />
            </Field>

            <Field id="account-name" label="Name">
              <Input
                id="account-name"
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                maxLength={120}
                placeholder="Tooling & Subscriptions"
                required
              />
            </Field>

            <Field
              id="account-parent"
              label="Sits under (optional)"
              hint="A subaccount rolls up into its parent on every report, so both must be the same type."
            >
              <Select
                id="account-parent"
                aria-describedby="account-parent-hint"
                value={form.parentAccountId}
                onChange={(e) => set('parentAccountId', e.target.value)}
                disabled={!form.type}
              >
                <option value="">Nothing — this is a top-level account</option>
                {parentCandidates.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} {a.name}
                  </option>
                ))}
              </Select>
            </Field>

            {/* FR-13. Declaring the pairing is what lets a statement net the
                two — the Balance Sheet already subtracts Accumulated
                Depreciation from the asset it belongs to, and it can only do
                that because the pair is recorded here. */}
            <div className="space-y-1.5 rounded-md border border-border p-3">
              <div className="flex items-start gap-2">
                <input
                  id="account-is-contra"
                  type="checkbox"
                  className="mt-1 h-4 w-4"
                  checked={form.isContra}
                  onChange={(e) => set('isContra', e.target.checked)}
                />
                <div>
                  <Label htmlFor="account-is-contra">This account offsets another one</Label>
                  <p id="account-is-contra-hint" className="text-xs text-muted-foreground">
                    A contra account exists only to reduce a companion — Accumulated Depreciation
                    against the equipment it was charged on. Statements show the pair netted.
                  </p>
                </div>
              </div>
              {form.isContra && (
                <Field id="account-contra-of" label="Offsets">
                  <Select
                    id="account-contra-of"
                    value={form.contraOfAccountId}
                    onChange={(e) => set('contraOfAccountId', e.target.value)}
                  >
                    <option value="">Choose the account it reduces…</option>
                    {companionCandidates.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} {a.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
            </div>

            {/* FR-14 — where this account lands on each statement. Every
                combination is offered because the service accepts every
                combination: it defaults by type and treats the rest as the
                user's call, and a form that pruned the list would be
                inventing a rule the engine does not hold. */}
            {CLASSIFICATION_FIELDS.map((field) => (
              <Field
                key={field.key}
                id={`account-${field.key}`}
                label={field.label}
                hint={`Where this account appears on the ${CLASSIFICATION_STATEMENT[field.key]}.`}
              >
                <Select
                  id={`account-${field.key}`}
                  aria-describedby={`account-${field.key}-hint`}
                  value={form[field.key]}
                  onChange={(e) => set(field.key, e.target.value)}
                >
                  <option value="">
                    {isEdit ? 'Not classified' : 'Use the default for this type'}
                  </option>
                  {field.options.map((option) => (
                    <option key={option} value={option}>
                      {field.optionLabel[option]}
                    </option>
                  ))}
                </Select>
              </Field>
            ))}

            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>
                  {isEdit ? "Couldn't save this" : "Couldn't add this account"}
                </AlertTitle>
                <AlertDescription>
                  {mutation.error instanceof ApiError
                    ? mutation.error.message
                    : 'Something went wrong. Nothing was changed and what you typed is still here.'}
                </AlertDescription>
              </Alert>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            {/* §6.4's loading state comes from the primitive: the label
                stays put and a spinner plus an announced word are added,
                rather than the button changing its own name mid-request and
                becoming a different control to anyone listening. */}
            <Button type="submit" loading={mutation.isPending} loadingLabel="Saving…">
              {isEdit ? 'Save changes' : 'Add account'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

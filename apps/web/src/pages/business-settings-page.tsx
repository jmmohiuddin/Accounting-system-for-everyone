import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { SlidersHorizontal, Upload } from 'lucide-react';
import type { PolicySettingDto, PolicyValueDto } from '@nfos/shared';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { ApiError } from '@/api';
import { useMode } from '@/mode';
import { formatMoney } from '@/lib/format-money.js';
import { useCapitalisationGuidance, usePolicies, useUpdatePolicy } from '@/query';

/**
 * Business Settings — FR-03, FR-04.
 *
 * ══════════════════════════════════════════════════════════════════════
 *  The screen that could not exist
 * ══════════════════════════════════════════════════════════════════════
 *
 * `PolicyRepository` was `findAll` and `findByKey` and nothing else, for
 * its whole life. `seed.ts` wrote eight rows and the product could not
 * change one of them, so "set materiality and capitalization thresholds"
 * was not an un-surfaced feature — it was impossible. This is the first
 * screen that writes to that table.
 *
 * ── Every field here changes something ──────────────────────────────────
 *
 * The server sends only the settings a consumer actually reads. Six of the
 * eight seeded policies are read by nothing, and they are deliberately
 * absent rather than shown greyed out: a control the founder can see and
 * cannot trust is worse than one they never met, and `policy-registry.ts`
 * records each omission with its reason.
 *
 * That is also why every row prints its **effect** under its label. A
 * settings screen earns trust by saying what changes, and a founder who
 * edits a number and cannot tell whether anything happened will not edit
 * another one.
 *
 * ── Nothing here is computed in the browser (A6) ────────────────────────
 *
 * The label, the help text, the effect sentence, the default, whether the
 * value has been customised, and the capitalise-or-expense recommendation
 * all arrive finished. This page renders a control for the `kind` it is
 * told and sends a value back. It does not know what a legal tolerance is,
 * and it never compares an amount against a threshold itself — the live
 * preview below asks the server, which is the same code path a purchase
 * screen will use.
 */
export function BusinessSettingsPage() {
  const policies = usePolicies();

  return (
    <div className="space-y-8 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Business Settings</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          The figures this product uses when it makes a judgement for you. Each one says what it
          changes, and only settings that change something appear here.
        </p>
      </div>

      <QueryBoundary
        isLoading={policies.isLoading}
        isError={policies.isError}
        error={policies.error}
        loadingFallback={<SettingsSkeleton />}
      >
        {policies.data && (
          <div className="space-y-4">
            {policies.data.settings.map((setting) => (
              <SettingRow key={setting.key} setting={setting} />
            ))}
          </div>
        )}
      </QueryBoundary>

      <CapitalisationPreview />
      <ImportEntry />
    </div>
  );
}

/**
 * The door to the CSV importer (FR-200).
 *
 * Business Settings rather than the Reports index, because an import is not
 * a report — it is setup, and this is the screen a founder is already on
 * when they are setting the business up.
 *
 * ── Why the link is gated as well as the route ─────────────────────────
 *
 * `/imports` is Accounting-only: two of its five kinds map columns called
 * Debit and Credit, which are the words in the user's own file and have no
 * honest Simple-mode paraphrase, so §2.1's rule applies — hide the surface
 * rather than rename it into something it is not.
 *
 * A route gate alone would leave a Simple-mode reader a link that lands
 * them on a refusal. V-01b is explicit that the answer is to NOT BUILD the
 * link rather than to dim it: a disabled control still tells someone there
 * is a room they are not allowed into, and a working link into an
 * explanation of why they cannot be there is worse again — it spends their
 * click to tell them no.
 */
function ImportEntry() {
  const { isAccounting } = useMode();
  if (!isAccounting) return null;

  return (
    <section aria-labelledby="import-entry-heading" className="space-y-2">
      <h2 id="import-entry-heading" className="text-lg font-semibold text-foreground">
        Bring in your records
      </h2>
      <p className="max-w-2xl text-sm text-muted-foreground">
        Import what you already have from a spreadsheet — your categories, customers, suppliers,
        what you started with, and past transactions. Nothing is written until you have seen exactly
        what will happen, and a file goes in whole or not at all.
      </p>
      <Button asChild variant="outline">
        <Link to="/imports">
          <Upload className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Bring in your records
        </Link>
      </Button>
    </section>
  );
}

function SettingsSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading settings">
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-28" />
      ))}
    </div>
  );
}

/** The stored value as text a form field can hold. */
function toText(value: PolicyValueDto): string {
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function SettingRow({ setting }: { setting: PolicySettingDto }) {
  const [draft, setDraft] = useState(() => toText(setting.value));
  const mutation = useUpdatePolicy();
  const inputId = `policy-${setting.key}`;

  const dirty = draft !== toText(setting.value);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // The one piece of interpretation this page does, and it is about the
    // WIRE FORMAT rather than the value: money crosses this boundary as a
    // string and a whole-number setting as a number (Architecture §31).
    // Sending a threshold as a JSON number would make it an IEEE-754
    // double, which is why the server refuses one.
    const value: PolicyValueDto = setting.kind === 'INTEGER' ? Number(draft) : draft;
    mutation.mutate({ key: setting.key, value });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-lg border border-border bg-card p-4">
      <div className="space-y-1">
        <Label htmlFor={inputId}>{setting.label}</Label>
        <p className="text-sm text-muted-foreground">{setting.help}</p>
        {/* What changes when this changes. The reason a settings screen is
            believable at all. */}
        <p className="text-sm text-foreground">{setting.effect}</p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Input
            id={inputId}
            value={draft}
            inputMode={setting.kind === 'BOOLEAN' ? 'text' : 'decimal'}
            onChange={(event) => setDraft(event.target.value)}
            className="max-w-[16rem]"
          />
        </div>
        <Button type="submit" disabled={!dirty} loading={mutation.isPending}>
          Save
        </Button>
        <p className="text-xs text-muted-foreground">
          {setting.customised
            ? `You changed this. It ships as ${toText(setting.defaultValue)}.`
            : /* Never set and set-back-to-the-default are different facts,
                 and the server distinguishes them. */
              setting.updatedAt === null
              ? 'Never changed — using the figure this product ships with.'
              : `Saved, and it matches the figure this product ships with.`}
        </p>
      </div>

      {mutation.isError && (
        <Alert variant="destructive">
          <AlertTitle>That value was not saved</AlertTitle>
          {/* The server's own message, verbatim. Its validators are written
              for a founder to read — "must be a whole number of days", not
              "expected number, received string" — so replacing it here with
              something generic would throw away the useful half. */}
          <AlertDescription>
            {mutation.error instanceof ApiError ? mutation.error.message : 'Something went wrong.'}
          </AlertDescription>
        </Alert>
      )}
    </form>
  );
}

/**
 * FR-111, and the reason the capitalization threshold is not a figure
 * typed into a void.
 *
 * A founder setting a threshold is really asking "what will this do to the
 * next thing I buy?" — so the screen answers that question, using the same
 * server endpoint a purchase screen will call. The recommendation and its
 * sentence are composed server-side; nothing here compares an amount
 * against a threshold.
 */
function CapitalisationPreview() {
  const [amount, setAmount] = useState('');
  const guidance = useCapitalisationGuidance(amount.trim());

  return (
    <section aria-labelledby="capitalisation-preview-heading" className="space-y-3">
      <div>
        <h2 id="capitalisation-preview-heading" className="text-lg font-semibold text-foreground">
          Try it against a purchase
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Type what something cost and see what the figures above would advise. This is a suggestion
          and nothing more — nothing in this product refuses a purchase because of it.
        </p>
      </div>

      <div className="max-w-xs space-y-1.5">
        <Label htmlFor="capitalisation-amount">Amount</Label>
        <Input
          id="capitalisation-amount"
          inputMode="decimal"
          placeholder="0.00"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
      </div>

      {guidance.isError && (
        <p className="text-sm text-muted-foreground">
          That advice could not be worked out just now.
        </p>
      )}

      {guidance.data && (
        <div className="flex items-start gap-3 rounded-lg border border-border bg-card p-4">
          <SlidersHorizontal
            className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <div>
            {/* C-01: the figure is plain foreground ink. This panel gives
                advice; it does not colour a number for being large. */}
            <p className="text-sm font-medium text-foreground">
              {formatMoney(guidance.data.amount)} —{' '}
              {guidance.data.recommendation === 'EQUIPMENT_REGISTER'
                ? 'record this in the equipment register'
                : 'record this as a running cost'}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">{guidance.data.reason}</p>
          </div>
        </div>
      )}
    </section>
  );
}

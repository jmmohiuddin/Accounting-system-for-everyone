import { useMemo, useState, type FormEvent } from 'react';
import type { DepreciationMethod } from '@nfos/shared';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Select } from '@/components/ui/select.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { MoneyAccountSelect } from '@/components/journal/money-account-select.js';
import { useAcquireAsset, useAssetCategories } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';
const UNITS_PATTERN = '^\\d+(\\.\\d{1,4})?$';

export const METHOD_LABELS: Record<DepreciationMethod, string> = {
  STRAIGHT_LINE: 'Straight line — the same amount every month',
  DOUBLE_DECLINING: 'Double declining — more early, less later',
  UNITS_OF_PRODUCTION: 'Units of production — by how much it is used',
  NONE: "None — this doesn't lose value",
};

export interface CreateAssetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Atomic on the backend (founder decision 2026-07-27): this one action
 * creates the Asset Register row, posts its acquisition journal entry AND
 * writes its entire depreciation schedule together, or none of it happens.
 *
 * ── Why the category is picked FIRST, and why it moves other fields ────
 *
 * The category decides two things the founder should not have to state
 * twice: whether this is a fixed asset or an intangible (which sets the
 * three accounts it posts through), and what its useful life and method
 * DEFAULT to (FR-112). So choosing "Vehicle" fills in 60 months and
 * straight line, and choosing "Patent" fills in 240 months and reveals the
 * legal-life field that only an intangible has.
 *
 * The defaults are pre-filled rather than left blank because a blank field
 * with a server-side default is a field the founder cannot see the
 * consequence of. Every one is editable before saving.
 */
export function CreateAssetDialog({ open, onOpenChange }: CreateAssetDialogProps) {
  const categories = useAssetCategories();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [cost, setCost] = useState('');
  const [salvageValue, setSalvageValue] = useState('0.00');
  const [usefulLifeMonths, setUsefulLifeMonths] = useState('');
  const [legalLifeMonths, setLegalLifeMonths] = useState('');
  const [method, setMethod] = useState<DepreciationMethod>('STRAIGHT_LINE');
  const [totalExpectedUnits, setTotalExpectedUnits] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [inServiceDate, setInServiceDate] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [notes, setNotes] = useState('');
  const mutation = useAcquireAsset();
  const notify = useNotify();

  const selectedCategory = useMemo(
    () => (categories.data ?? []).find((c) => c.id === categoryId),
    [categories.data, categoryId],
  );
  const isIntangible = selectedCategory?.assetClass === 'INTANGIBLE';

  function chooseCategory(nextId: string) {
    setCategoryId(nextId);
    const category = (categories.data ?? []).find((c) => c.id === nextId);
    if (!category) return;
    // FR-112's defaults, made visible. Overwriting whatever was typed is
    // deliberate: changing the category is a statement about what KIND of
    // thing this is, and carrying a laptop's 36 months onto a patent would
    // be a worse surprise than losing an edit made a moment ago.
    setUsefulLifeMonths(String(category.defaultUsefulLifeMonths));
    setMethod(category.defaultDepreciationMethod);
    if (category.assetClass === 'TANGIBLE') setLegalLifeMonths('');
  }

  function reset() {
    setName('');
    setDescription('');
    setCategoryId('');
    setCost('');
    setSalvageValue('0.00');
    setUsefulLifeMonths('');
    setLegalLifeMonths('');
    setMethod('STRAIGHT_LINE');
    setTotalExpectedUnits('');
    setPurchaseDate('');
    setInServiceDate('');
    setMoneyAccountId('');
    setNotes('');
    mutation.reset();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      {
        name,
        description: description || undefined,
        categoryId,
        cost,
        salvageValue: salvageValue || undefined,
        usefulLifeMonths: usefulLifeMonths ? Number(usefulLifeMonths) : undefined,
        legalLifeMonths: isIntangible && legalLifeMonths ? Number(legalLifeMonths) : undefined,
        depreciationMethod: method,
        totalExpectedUnits:
          method === 'UNITS_OF_PRODUCTION' && totalExpectedUnits ? totalExpectedUnits : undefined,
        purchaseDate: purchaseDate || undefined,
        inServiceDate: inServiceDate || undefined,
        moneyAccountId,
        notes: notes || undefined,
      },
      {
        onSuccess: (asset) => {
          notify.notifySuccess(
            'Asset acquired',
            `${asset.assetNumber} "${asset.name}" is now in the register.`,
          );
          reset();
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
        if (!next) reset();
      }}
    >
      <DialogContent>
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Acquire an Asset</DialogTitle>
            <DialogDescription>
              Saved the moment you record it, and the money comes out of the Money Location you pick
              below — the same as buying anything else, except the business keeps this rather than
              spending it. Its whole depreciation schedule is worked out now, and you can see every
              month of it before any of it is recorded.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="new-asset-name">Name</Label>
              <Input
                id="new-asset-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder='e.g. MacBook Pro 16"'
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-asset-category">Category</Label>
              <Select
                id="new-asset-category"
                value={categoryId}
                onChange={(e) => chooseCategory(e.target.value)}
                required
              >
                <option value="">Choose a category…</option>
                {(categories.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.assetClass === 'INTANGIBLE' ? ' (intangible)' : ''}
                  </option>
                ))}
              </Select>
              {selectedCategory && (
                <p className="text-xs text-muted-foreground">
                  Usually written off over {selectedCategory.defaultUsefulLifeMonths} months. You
                  can change that below for this one.
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-asset-cost">Cost</Label>
              <Input
                id="new-asset-cost"
                inputMode="decimal"
                pattern={AMOUNT_PATTERN}
                placeholder="0.00"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-asset-salvage">Worth at the end</Label>
                <Input
                  id="new-asset-salvage"
                  inputMode="decimal"
                  pattern={AMOUNT_PATTERN}
                  placeholder="0.00"
                  value={salvageValue}
                  onChange={(e) => setSalvageValue(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  What you expect it to still be worth when you are done with it. It never gets
                  written down below this.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-asset-useful-life">Useful life (months)</Label>
                <Input
                  id="new-asset-useful-life"
                  inputMode="numeric"
                  value={usefulLifeMonths}
                  onChange={(e) => setUsefulLifeMonths(e.target.value)}
                  placeholder="60"
                />
              </div>
            </div>

            {isIntangible && (
              <div className="space-y-1.5">
                <Label htmlFor="new-asset-legal-life">Legal life (months)</Label>
                <Input
                  id="new-asset-legal-life"
                  inputMode="numeric"
                  value={legalLifeMonths}
                  onChange={(e) => setLegalLifeMonths(e.target.value)}
                  placeholder="240"
                />
                <p className="text-xs text-muted-foreground">
                  How long the legal protection lasts. Whichever is SHORTER — this or the useful
                  life — is what it gets written off over, and the schedule says which one that was.
                </p>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="new-asset-method">How it loses value</Label>
              <Select
                id="new-asset-method"
                value={method}
                onChange={(e) => setMethod(e.target.value as DepreciationMethod)}
              >
                {(Object.keys(METHOD_LABELS) as DepreciationMethod[])
                  // FR-121: an intangible is amortized straight-line. The
                  // other two are not offered rather than offered and
                  // rejected — a control that exists and always fails is
                  // worse than one that was never there.
                  .filter((m) => !isIntangible || m === 'STRAIGHT_LINE' || m === 'NONE')
                  .map((m) => (
                    <option key={m} value={m}>
                      {METHOD_LABELS[m]}
                    </option>
                  ))}
              </Select>
            </div>

            {method === 'UNITS_OF_PRODUCTION' && (
              <div className="space-y-1.5">
                <Label htmlFor="new-asset-units">Total expected units</Label>
                <Input
                  id="new-asset-units"
                  inputMode="decimal"
                  pattern={UNITS_PATTERN}
                  value={totalExpectedUnits}
                  onChange={(e) => setTotalExpectedUnits(e.target.value)}
                  placeholder="e.g. 90000"
                  required
                />
                <p className="text-xs text-muted-foreground">
                  Hours, kilometres, pieces — whatever you measure its use in, over its whole life.
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-asset-purchase-date">Bought on</Label>
                <Input
                  id="new-asset-purchase-date"
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-asset-in-service-date">Started using it</Label>
                <Input
                  id="new-asset-in-service-date"
                  type="date"
                  value={inServiceDate}
                  onChange={(e) => setInServiceDate(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Leave blank if that was the day you bought it. This is the month it starts losing
                  value from.
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="new-asset-money-account">Paid from</Label>
              <MoneyAccountSelect
                id="new-asset-money-account"
                value={moneyAccountId}
                onChange={setMoneyAccountId}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-asset-description">Description</Label>
              <Input
                id="new-asset-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional — serial number, model, where it lives"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-asset-notes">Notes</Label>
              <Input
                id="new-asset-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional"
              />
            </div>
            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't acquire this asset</AlertTitle>
                <AlertDescription>
                  {mutation.error instanceof ApiError
                    ? mutation.error.message
                    : 'Something went wrong.'}
                </AlertDescription>
              </Alert>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Acquiring…' : 'Acquire Asset'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

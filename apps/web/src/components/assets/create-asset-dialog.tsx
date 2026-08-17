import { useState, type FormEvent } from 'react';
import type { AssetCategory } from '@nfos/shared';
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
import { useAcquireAsset } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

const CATEGORIES: { value: AssetCategory; label: string }[] = [
  { value: 'EQUIPMENT', label: 'Equipment' },
  { value: 'FURNITURE', label: 'Furniture' },
  { value: 'ELECTRONICS', label: 'Electronics' },
  { value: 'VEHICLE', label: 'Vehicle' },
  { value: 'OTHER', label: 'Other' },
];

export interface CreateAssetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Atomic on the backend (founder decision 2026-07-27): this one action
 * creates the Asset Register row AND posts its acquisition journal entry
 * together, or neither happens. Category is pure metadata (founder
 * decision) — every acquisition posts to the same 1500 Fixed Assets
 * account regardless of which category is picked here. */
export function CreateAssetDialog({ open, onOpenChange }: CreateAssetDialogProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<AssetCategory>('EQUIPMENT');
  const [cost, setCost] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [notes, setNotes] = useState('');
  const mutation = useAcquireAsset();
  const notify = useNotify();

  function reset() {
    setName('');
    setCategory('EQUIPMENT');
    setCost('');
    setMoneyAccountId('');
    setNotes('');
    mutation.reset();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      { name, category, cost, moneyAccountId, notes: notes || undefined },
      {
        onSuccess: (asset) => {
          notify.notifySuccess('Asset acquired', `"${asset.name}" is now in the register.`);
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
              spending it.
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
                value={category}
                onChange={(e) => setCategory(e.target.value as AssetCategory)}
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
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

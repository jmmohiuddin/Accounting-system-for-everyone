import { useState, type FormEvent } from 'react';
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
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { MoneyAccountSelect } from '@/components/journal/money-account-select.js';
import { formatMoney } from '@/lib/format-money.js';
import { useDisposalPreview, useDisposeAsset } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';

export interface DisposeAssetDialogProps {
  assetId: string;
  assetName: string;
  cost: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Atomic on the backend (founder decision 2026-07-27): this one action
 * posts the ASSET_DISPOSAL journal entry AND updates the Asset row
 * together, or neither happens — and can only ever happen once per asset.
 * Proceeds of exactly 0.00 are valid (a scrapped or donated asset with no
 * money changing hands still has a loss to record).
 *
 * ── The "Outcome" select is gone, and that is the change ───────────────
 *
 * It used to ask the founder to choose between "Sold" and "Disposed". That
 * question no longer exists: the accounting status has one terminal value,
 * and whether it was a SALE is stated by the proceeds — a fact, rather
 * than a second label that could contradict it. One fewer decision, and
 * one fewer way for the register to disagree with itself.
 *
 * ── What replaced it: FR-115's preview ─────────────────────────────────
 *
 * The gain or loss appears as soon as an amount is typed, together with
 * the reasoning behind it. It comes from the SERVER, computed by the same
 * function that will post it — so what is shown here and what lands in the
 * ledger cannot differ. That matters more than it sounds: the figure is
 * measured against BOOK VALUE, not cost, and a founder who has watched
 * depreciation accumulate for two years needs to see which of the two the
 * system used before agreeing to it.
 */
export function DisposeAssetDialog({
  assetId,
  assetName,
  cost,
  open,
  onOpenChange,
}: DisposeAssetDialogProps) {
  const [disposalProceeds, setDisposalProceeds] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const mutation = useDisposeAsset(assetId);
  const notify = useNotify();

  const proceedsAreZero = disposalProceeds === '' || Number(disposalProceeds) === 0;

  // Only asked for once the amount is a complete, valid figure — a preview
  // that re-fetched on every keystroke of "12500" would show the gain on
  // 1, then 12, then 125, each one confidently wrong.
  const previewProceeds = new RegExp(AMOUNT_PATTERN).test(disposalProceeds) ? disposalProceeds : '';
  const preview = useDisposalPreview(open ? assetId : undefined, previewProceeds);

  function reset() {
    setDisposalProceeds('');
    setMoneyAccountId('');
    mutation.reset();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      {
        disposalProceeds: disposalProceeds || '0.00',
        moneyAccountId: proceedsAreZero ? undefined : moneyAccountId,
      },
      {
        onSuccess: () => {
          notify.notifySuccess('Asset disposed', `${assetName} is no longer in the register.`);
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
            <DialogTitle>Dispose {assetName}</DialogTitle>
            <DialogDescription>
              What it cost you: {cost}. Saved the moment you record it, along with whatever the
              business gained or lost against what it is worth on the books today. This can only be
              done once for this item.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="dispose-proceeds">Proceeds received</Label>
              <Input
                id="dispose-proceeds"
                inputMode="decimal"
                pattern={AMOUNT_PATTERN}
                placeholder="0.00"
                value={disposalProceeds}
                onChange={(e) => setDisposalProceeds(e.target.value)}
                required
              />
              <p className="text-xs text-muted-foreground">
                Leave at 0.00 for a scrapped or donated asset — whatever it is still worth on the
                books is recorded as a loss.
              </p>
            </div>
            {!proceedsAreZero && (
              <div className="space-y-1.5">
                <Label htmlFor="dispose-money-account">Received into</Label>
                <MoneyAccountSelect
                  id="dispose-money-account"
                  value={moneyAccountId}
                  onChange={setMoneyAccountId}
                  required
                />
              </div>
            )}

            {preview.data && (
              <div className="rounded-md border border-border bg-muted/40 p-3">
                <h3 className="text-sm font-medium text-foreground">
                  {preview.data.outcome === 'GAIN' && (
                    <>Gain of {formatMoney(preview.data.gainLoss)}</>
                  )}
                  {preview.data.outcome === 'LOSS' && (
                    <>Loss of {formatMoney(preview.data.gainLoss.replace('-', ''))}</>
                  )}
                  {preview.data.outcome === 'NEITHER' && <>Neither a gain nor a loss</>}
                </h3>
                <ol className="mt-2 space-y-1">
                  {preview.data.reasoning.map((step) => (
                    <li key={step} className="text-xs text-muted-foreground">
                      {step}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't dispose this asset</AlertTitle>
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
            <Button type="submit" variant="destructive" disabled={mutation.isPending}>
              {mutation.isPending ? 'Disposing…' : 'Dispose Asset'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

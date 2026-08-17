import { useState, type FormEvent } from 'react';
import type { AssetStatus } from '@nfos/shared';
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
import { useDisposeAsset } from '@/query';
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

/** Atomic on the backend (founder decision 2026-07-27): this one action
 * posts the ASSET_DISPOSAL journal entry AND updates the Asset row
 * together, or neither happens — and can only ever happen once per
 * asset. Proceeds of exactly 0.00 are valid (a scrapped/donated asset
 * with no money changing hands still needs a tracked loss). */
export function DisposeAssetDialog({
  assetId,
  assetName,
  cost,
  open,
  onOpenChange,
}: DisposeAssetDialogProps) {
  const [disposalProceeds, setDisposalProceeds] = useState('');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [targetStatus, setTargetStatus] =
    useState<Extract<AssetStatus, 'SOLD' | 'DISPOSED'>>('SOLD');
  const mutation = useDisposeAsset(assetId);
  const notify = useNotify();

  const proceedsAreZero = disposalProceeds === '' || Number(disposalProceeds) === 0;

  function reset() {
    setDisposalProceeds('');
    setMoneyAccountId('');
    setTargetStatus('SOLD');
    mutation.reset();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      {
        disposalProceeds: disposalProceeds || '0.00',
        moneyAccountId: proceedsAreZero ? undefined : moneyAccountId,
        targetStatus,
      },
      {
        onSuccess: () => {
          notify.notifySuccess(
            'Asset disposed',
            `${assetName} is now ${targetStatus.toLowerCase()}.`,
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
            <DialogTitle>Dispose {assetName}</DialogTitle>
            <DialogDescription>
              What it cost you: {cost}. Saved the moment you record it, along with whatever the
              business gained or lost against what it was paid. This can only be done once for this
              item.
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
                Leave at 0.00 for a scrapped or donated asset — the whole of what it cost you is
                recorded as a loss.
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
            <div className="space-y-1.5">
              <Label htmlFor="dispose-status">Outcome</Label>
              <Select
                id="dispose-status"
                value={targetStatus}
                onChange={(e) =>
                  setTargetStatus(e.target.value as Extract<AssetStatus, 'SOLD' | 'DISPOSED'>)
                }
              >
                <option value="SOLD">Sold</option>
                <option value="DISPOSED">Disposed (scrapped/donated)</option>
              </Select>
            </div>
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

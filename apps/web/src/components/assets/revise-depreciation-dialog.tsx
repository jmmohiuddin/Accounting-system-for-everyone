import { useState, type FormEvent } from 'react';
import type { AssetDto, DepreciationMethod } from '@nfos/shared';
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
import { useReviseDepreciationTerms } from '@/query';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';
import { METHOD_LABELS } from './create-asset-dialog.js';

const AMOUNT_PATTERN = '^\\d+(\\.\\d{1,2})?$';
const UNITS_PATTERN = '^\\d+(\\.\\d{1,4})?$';

export interface ReviseDepreciationDialogProps {
  asset: AssetDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * TRD §4.10's controlled regeneration, as a form.
 *
 * ── What the founder needs told, and why it is stated up front ─────────
 *
 * Changing these terms rewrites the plan — but ONLY the part that has not
 * happened yet. Months already recorded stay exactly as they were recorded,
 * because each one has a real journal entry behind it and rewriting the row
 * would leave that entry explained by a plan that no longer describes it.
 *
 * That is not obvious from a form full of number fields, and a founder who
 * assumes the opposite would either avoid a correction they should make or
 * make one expecting history to be restated. So the dialog says it in the
 * description rather than leaving it to be discovered.
 */
export function ReviseDepreciationDialog({
  asset,
  open,
  onOpenChange,
}: ReviseDepreciationDialogProps) {
  const [salvageValue, setSalvageValue] = useState(asset.salvageValue);
  const [usefulLifeMonths, setUsefulLifeMonths] = useState(String(asset.usefulLifeMonths));
  const [legalLifeMonths, setLegalLifeMonths] = useState(
    asset.legalLifeMonths === null ? '' : String(asset.legalLifeMonths),
  );
  const [method, setMethod] = useState<DepreciationMethod>(asset.depreciationMethod);
  const [totalExpectedUnits, setTotalExpectedUnits] = useState(asset.totalExpectedUnits ?? '');
  const mutation = useReviseDepreciationTerms(asset.id);
  const notify = useNotify();

  const isIntangible = asset.assetClass === 'INTANGIBLE';

  function reset() {
    setSalvageValue(asset.salvageValue);
    setUsefulLifeMonths(String(asset.usefulLifeMonths));
    setLegalLifeMonths(asset.legalLifeMonths === null ? '' : String(asset.legalLifeMonths));
    setMethod(asset.depreciationMethod);
    setTotalExpectedUnits(asset.totalExpectedUnits ?? '');
    mutation.reset();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(
      {
        salvageValue: salvageValue || '0.00',
        usefulLifeMonths: Number(usefulLifeMonths),
        legalLifeMonths: isIntangible && legalLifeMonths ? Number(legalLifeMonths) : null,
        depreciationMethod: method,
        totalExpectedUnits:
          method === 'UNITS_OF_PRODUCTION' && totalExpectedUnits ? totalExpectedUnits : null,
      },
      {
        onSuccess: () => {
          notify.notifySuccess(
            'Schedule rebuilt',
            'Months already recorded are untouched. Everything still to come has been worked out again.',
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
        if (!next) reset();
      }}
    >
      <DialogContent>
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Change how {asset.name} loses value</DialogTitle>
            <DialogDescription>
              Every month already recorded stays exactly as it was recorded — each one has a real
              entry behind it. Only the months still to come are worked out again, starting from
              what the asset is worth on the books today.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="revise-salvage">Worth at the end</Label>
                <Input
                  id="revise-salvage"
                  inputMode="decimal"
                  pattern={AMOUNT_PATTERN}
                  value={salvageValue}
                  onChange={(e) => setSalvageValue(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="revise-useful-life">Useful life (months)</Label>
                <Input
                  id="revise-useful-life"
                  inputMode="numeric"
                  value={usefulLifeMonths}
                  onChange={(e) => setUsefulLifeMonths(e.target.value)}
                  required
                />
                <p className="text-xs text-muted-foreground">
                  Counted from when it went into service, not from today — so this has to be longer
                  than the months already recorded.
                </p>
              </div>
            </div>

            {isIntangible && (
              <div className="space-y-1.5">
                <Label htmlFor="revise-legal-life">Legal life (months)</Label>
                <Input
                  id="revise-legal-life"
                  inputMode="numeric"
                  value={legalLifeMonths}
                  onChange={(e) => setLegalLifeMonths(e.target.value)}
                  placeholder="Leave blank if protection does not expire"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="revise-method">How it loses value</Label>
              <Select
                id="revise-method"
                value={method}
                onChange={(e) => setMethod(e.target.value as DepreciationMethod)}
              >
                {(Object.keys(METHOD_LABELS) as DepreciationMethod[])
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
                <Label htmlFor="revise-units">Total expected units</Label>
                <Input
                  id="revise-units"
                  inputMode="decimal"
                  pattern={UNITS_PATTERN}
                  value={totalExpectedUnits}
                  onChange={(e) => setTotalExpectedUnits(e.target.value)}
                  required
                />
              </div>
            )}

            {mutation.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't rebuild the schedule</AlertTitle>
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
              {mutation.isPending ? 'Rebuilding…' : 'Rebuild the schedule'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

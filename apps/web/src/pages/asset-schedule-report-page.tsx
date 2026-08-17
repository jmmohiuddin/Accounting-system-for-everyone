import { Fragment, useState } from 'react';
import type { AssetClass } from '@nfos/shared';
import { usePostDueDepreciation, useAssetScheduleReport } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Button } from '@/components/ui/button.js';
import { Label } from '@/components/ui/label.js';
import { Select } from '@/components/ui/select.js';
import { Input } from '@/components/ui/input.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatMoney } from '@/lib/format-money.js';
import { useNotify } from '@/providers';
import { ApiError } from '@/api';

/**
 * FR-116 — "Fixed asset schedule report: cost, additions, disposals,
 * depreciation, accumulated depreciation and net book value per category —
 * the supporting schedule an accountant expects." FR-123 is the same
 * report for intangibles, which is why it is the same page with one filter
 * rather than a second page that would drift.
 *
 * ── The one thing worth knowing about these numbers ────────────────────
 *
 * The depreciation columns come from the LEDGER, not from the schedule. A
 * schedule with twelve months planned and nothing posted reports zero
 * here, which is the truth — the plan is not the ledger. That is why the
 * page offers to post what is outstanding rather than quietly showing what
 * the plan predicts: an accountant reading this needs it to agree with the
 * trial balance, and the only way to make it agree is to actually post.
 */
export function AssetScheduleReportPage() {
  const notify = useNotify();
  const [assetClass, setAssetClass] = useState<AssetClass>('TANGIBLE');
  const [asOf, setAsOf] = useState('');
  const [from, setFrom] = useState('');

  const { data, isLoading, isError, error, refetch } = useAssetScheduleReport({
    assetClass,
    asOf: asOf || undefined,
    from: from || undefined,
  });
  const postDue = usePostDueDepreciation();

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">
            {data?.title ?? 'Asset Schedule'}
          </h1>
          <p className="text-sm text-muted-foreground">
            What you own, what it cost, how much of it has been written off, and what it is worth on
            the books — grouped the way an accountant expects to read it.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() =>
            postDue.mutate(
              {},
              {
                onSuccess: (result) => {
                  notify.notifySuccess(
                    'Outstanding months recorded',
                    result.posted.length === 0
                      ? 'Nothing was outstanding — every month that has ended was already recorded.'
                      : `${result.posted.length} month(s) recorded across your assets.`,
                  );
                  void refetch();
                },
              },
            )
          }
          disabled={postDue.isPending}
        >
          {postDue.isPending ? 'Recording…' : 'Record outstanding months'}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="schedule-class">Kind</Label>
          <Select
            id="schedule-class"
            value={assetClass}
            onChange={(e) => setAssetClass(e.target.value as AssetClass)}
          >
            <option value="TANGIBLE">Fixed assets</option>
            <option value="INTANGIBLE">Intangibles</option>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="schedule-from">Period from</Label>
          <Input
            id="schedule-from"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Leave blank for the start of the current financial year.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="schedule-as-of">As at</Label>
          <Input
            id="schedule-as-of"
            type="date"
            value={asOf}
            onChange={(e) => setAsOf(e.target.value)}
          />
        </div>
      </div>

      {postDue.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't record the outstanding months</AlertTitle>
          <AlertDescription>
            {postDue.error instanceof ApiError ? postDue.error.message : 'Something went wrong.'}
          </AlertDescription>
        </Alert>
      )}

      <QueryBoundary isLoading={isLoading} isError={isError} error={error}>
        {data && (data.categories ?? []).length === 0 && (
          <p className="text-sm text-muted-foreground">
            Nothing to show — no {assetClass === 'INTANGIBLE' ? 'intangibles' : 'fixed assets'} were
            held at this date.
          </p>
        )}
        {data && data.totals && (data.categories ?? []).length > 0 && (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Category / asset</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                  <TableHead className="text-right">Added</TableHead>
                  <TableHead className="text-right">Disposed</TableHead>
                  <TableHead className="text-right">
                    {assetClass === 'INTANGIBLE' ? 'Amortized' : 'Depreciated'} this period
                  </TableHead>
                  <TableHead className="text-right">Written off to date</TableHead>
                  <TableHead className="text-right">Worth on the books</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.categories.map((category) => (
                  // A keyed Fragment, not a bare one: a category renders TWO
                  // sibling rows (its own subtotal and one per asset), and
                  // React needs the key on the element the map returns.
                  <Fragment key={category.categoryId}>
                    <TableRow className="bg-muted/40">
                      <TableCell className="font-medium">{category.categoryName}</TableCell>
                      <TableCell className="text-right font-medium">
                        {formatMoney(category.cost)}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {formatMoney(category.additions)}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {formatMoney(category.disposals)}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {formatMoney(category.depreciationForPeriod)}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {formatMoney(category.accumulatedDepreciation)}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {formatMoney(category.netBookValue)}
                      </TableCell>
                    </TableRow>
                    {(category.assets ?? []).map((asset) => (
                      <TableRow key={asset.assetId}>
                        <TableCell className="pl-8 text-muted-foreground">
                          <span className="font-mono text-xs">{asset.assetNumber}</span>{' '}
                          {asset.name}
                        </TableCell>
                        <TableCell className="text-right">{formatMoney(asset.cost)}</TableCell>
                        <TableCell className="text-right">{formatMoney(asset.additions)}</TableCell>
                        <TableCell className="text-right">{formatMoney(asset.disposals)}</TableCell>
                        <TableCell className="text-right">
                          {formatMoney(asset.depreciationForPeriod)}
                        </TableCell>
                        <TableCell className="text-right">
                          {formatMoney(asset.accumulatedDepreciation)}
                        </TableCell>
                        <TableCell className="text-right">
                          {formatMoney(asset.netBookValue)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </Fragment>
                ))}
                <TableRow className="border-t-2 border-foreground/40">
                  <TableCell className="font-semibold">Total</TableCell>
                  <TableCell className="text-right font-semibold">
                    {formatMoney(data.totals.cost)}
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    {formatMoney(data.totals.additions)}
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    {formatMoney(data.totals.disposals)}
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    {formatMoney(data.totals.depreciationForPeriod)}
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    {formatMoney(data.totals.accumulatedDepreciation)}
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    {formatMoney(data.totals.netBookValue)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}

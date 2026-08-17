import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Archive, CalendarRange, Trash2 } from 'lucide-react';
import { useArchiveAsset, useAsset, useDepreciationSchedule, useUpdateAsset } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { Badge } from '@/components/ui/badge.js';
import { Select } from '@/components/ui/select.js';
import { Label } from '@/components/ui/label.js';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.js';
import { StatCard } from '@/components/stat-card.js';
import { formatMoney } from '@/lib/format-money.js';
import { EntityTagPicker } from '@/components/tags/entity-tag-picker.js';
import { DocumentList } from '@/components/documents/document-list.js';
import { DisposeAssetDialog } from '@/components/assets/dispose-asset-dialog.js';
import { useNotify } from '@/providers';
import { useMode } from '@/mode';
import { STATUS_BADGE_VARIANT, STATUS_LABELS } from './assets-page.js';

function DetailSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Asset">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

export function AssetDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { isAccounting } = useMode();
  const notify = useNotify();
  const { data: asset, isLoading, isError, error } = useAsset(id);
  const schedule = useDepreciationSchedule(id);
  const archiveMutation = useArchiveAsset();
  const updateMutation = useUpdateAsset();

  const [disposeOpen, setDisposeOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);

  function handleArchive() {
    if (!asset) return;
    archiveMutation.mutate(asset.id, {
      onSuccess: () => {
        setArchiveConfirmOpen(false);
        notify.notifySuccess('Archived', `${asset.name} is now archived.`);
      },
    });
  }

  function handleInUseChange(next: 'yes' | 'no') {
    if (!asset) return;
    updateMutation.mutate({ id: asset.id, input: { inUse: next === 'yes' } });
  }

  const isDisposed = Boolean(asset?.disposalJournalEntryId);

  // What has ACTUALLY posted, which is not the same as what the plan says
  // will have posted by now. Taken from the last POSTED row rather than
  // from the row whose period has most recently ended, so an asset whose
  // job has not run yet reports the depreciation it really has.
  // Narrowed ONCE, here, rather than at each of the four uses below. An
  // asset with `depreciationMethod: NONE` has no schedule at all, and the
  // endpoint answers that with no `schedule` key rather than an empty one —
  // so `schedule.data?.schedule.length` reads `.length` of undefined and
  // takes the whole screen down with it. Four separate optional chains
  // would each have to remember that; one array cannot forget.
  const rows = schedule.data?.schedule ?? [];
  const lastPosted = [...rows].reverse().find((row) => row.status === 'POSTED');
  const accumulated = lastPosted?.accumulatedDepreciation ?? '0.00';
  const bookValue = lastPosted?.closingBookValue ?? asset?.cost ?? '0.00';
  const postedCount = rows.filter((r) => r.status === 'POSTED').length;
  const totalPeriods = rows.length;

  return (
    <div className="space-y-6 p-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to="/assets">
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to Assets
        </Link>
      </Button>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<DetailSkeleton />}
      >
        {asset && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-muted-foreground">
                    {asset.assetNumber}
                  </span>
                  <h1 className="text-xl font-semibold text-foreground">{asset.name}</h1>
                  <Badge variant={STATUS_BADGE_VARIANT[asset.status]}>
                    {STATUS_LABELS[asset.status]}
                  </Badge>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {asset.categoryName} · purchased{' '}
                  {new Date(asset.purchaseDate).toLocaleDateString()}
                  {asset.inServiceDate !== asset.purchaseDate && (
                    <> · in service {new Date(asset.inServiceDate).toLocaleDateString()}</>
                  )}
                </p>
                {asset.description && (
                  <p className="mt-1 text-sm text-muted-foreground">{asset.description}</p>
                )}
                {asset.notes && <p className="mt-1 text-sm text-muted-foreground">{asset.notes}</p>}
              </div>
              <div className="flex items-center gap-2">
                {/* V-01b: NOT BUILT in Simple mode rather than dimmed, or
                    left to fail on arrival. The schedule page refuses in
                    Simple mode — its own comment says why (ScheduleTable's
                    "Posted"/"Scheduled" are Tier 1) — and a button whose
                    only destination is a refusal is worse than no button. */}
                {isAccounting && (
                  <Button asChild variant="outline" size="sm">
                    <Link to={`/assets/${asset.id}/depreciation`}>
                      <CalendarRange className="mr-1.5 h-4 w-4" aria-hidden="true" />
                      {asset.assetClass === 'INTANGIBLE' ? 'Amortization' : 'Depreciation'}
                    </Link>
                  </Button>
                )}
                {!isDisposed && !asset.archivedAt && (
                  <Button variant="destructive" size="sm" onClick={() => setDisposeOpen(true)}>
                    <Trash2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Dispose
                  </Button>
                )}
                {!asset.archivedAt && (
                  <Button variant="outline" size="sm" onClick={() => setArchiveConfirmOpen(true)}>
                    <Archive className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Archive
                  </Button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <StatCard label="Cost" value={formatMoney(asset.cost)} />
              {!isDisposed && (
                <>
                  <StatCard label="Written off so far" value={formatMoney(accumulated)} />
                  <StatCard label="Worth on the books" value={formatMoney(bookValue)} />
                  <StatCard
                    label="Months recorded"
                    value={totalPeriods > 0 ? `${postedCount} of ${totalPeriods}` : 'None planned'}
                  />
                </>
              )}
              {isDisposed && (
                <StatCard
                  label="Disposal Proceeds"
                  value={formatMoney(asset.disposalProceeds ?? '0.00')}
                />
              )}
            </div>

            {/* Guarded on `term` itself, not on `schedule.data`. An asset
                with no depreciation plan is answered without a term, and
                the method check alone does not prove one arrived — the two
                facts come from different places, so only the value actually
                being read can vouch for itself. */}
            {schedule.data?.term && asset.depreciationMethod !== 'NONE' && (
              <p className="text-sm text-muted-foreground">{schedule.data.term.explanation}</p>
            )}

            {!isDisposed && (
              <div className="max-w-xs space-y-1.5">
                <Label htmlFor="asset-in-use-select">Currently in use</Label>
                <Select
                  id="asset-in-use-select"
                  value={asset.inUse ? 'yes' : 'no'}
                  onChange={(e) => handleInUseChange(e.target.value as 'yes' | 'no')}
                  disabled={updateMutation.isPending}
                >
                  <option value="yes">Yes, it is being used</option>
                  <option value="no">No, it is sitting idle</option>
                </Select>
                <p className="text-xs text-muted-foreground">
                  This is about whether anyone is using it, not about the books. An idle asset keeps
                  losing value all the same.
                </p>
              </div>
            )}

            <div className="space-y-2">
              <h2 className="text-sm font-medium text-foreground">Tags</h2>
              <EntityTagPicker entityType="asset" entityId={asset.id} />
            </div>

            {/* "Ledger" is Tier 1 (Document 8 §13.3) and this section
                headed it in BOTH modes — a real V-01 leak, carried in the
                vocabulary guard's KNOWN_LEAKS addressed to the Assets owner
                until now. Fixed rather than exempted: the section is the
                same section either way, so only the WORD is mode-aware.
                "Acquisition" and "Disposal" are not on the list, and
                "entry" without "journal" is not either — only the heading
                and the destination needed changing. */}
            <div className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground">
                {isAccounting ? 'Ledger' : 'Where this shows up in your records'}
              </h2>
              <p className="text-sm text-muted-foreground">
                {isAccounting ? 'Acquisition' : 'When you bought it'}:{' '}
                <Link
                  to={`/journal/${asset.acquisitionJournalEntryId}`}
                  className="hover:underline"
                >
                  {isAccounting ? 'View entry' : 'See the record'}
                </Link>
              </p>
              {isDisposed && (
                <p className="text-sm text-muted-foreground">
                  {isAccounting ? 'Disposal' : 'When you got rid of it'}:{' '}
                  <Link to={`/journal/${asset.disposalJournalEntryId}`} className="hover:underline">
                    {isAccounting ? 'View entry' : 'See the record'}
                  </Link>
                </p>
              )}
            </div>

            <DocumentList entityType="asset" entityId={asset.id} />
          </div>
        )}
      </QueryBoundary>

      {asset && (
        <>
          <DisposeAssetDialog
            assetId={asset.id}
            assetName={asset.name}
            cost={formatMoney(asset.cost)}
            open={disposeOpen}
            onOpenChange={setDisposeOpen}
          />
          <ConfirmDialog
            open={archiveConfirmOpen}
            onOpenChange={(open) => {
              setArchiveConfirmOpen(open);
              if (!open) archiveMutation.reset();
            }}
            title="Archive this asset?"
            description={
              `${asset.name} will no longer appear in the active register, but everything ` +
              'recorded about it stays exactly as it is, permanently.' +
              (archiveMutation.isError
                ? ` ${
                    archiveMutation.error instanceof Error
                      ? archiveMutation.error.message
                      : 'Could not archive this asset.'
                  }`
                : '')
            }
            confirmLabel="Archive asset"
            destructive
            loading={archiveMutation.isPending}
            onConfirm={handleArchive}
          />
        </>
      )}
    </div>
  );
}

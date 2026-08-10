import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Archive, Trash2 } from 'lucide-react';
import type { AssetCategory, AssetStatus } from '@nfos/shared';
import { useArchiveAsset, useAsset, useUpdateAsset } from '@/query';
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

const CATEGORY_LABELS: Record<AssetCategory, string> = {
  EQUIPMENT: 'Equipment',
  FURNITURE: 'Furniture',
  ELECTRONICS: 'Electronics',
  VEHICLE: 'Vehicle',
  OTHER: 'Other',
};

const STATUS_LABELS: Record<AssetStatus, string> = {
  IN_USE: 'In Use',
  IDLE: 'Idle',
  SOLD: 'Sold',
  DISPOSED: 'Disposed',
};

const STATUS_BADGE_VARIANT: Record<
  AssetStatus,
  'outline' | 'secondary' | 'success' | 'destructive'
> = {
  IN_USE: 'outline',
  IDLE: 'secondary',
  SOLD: 'success',
  DISPOSED: 'destructive',
};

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
  const notify = useNotify();
  const { data: asset, isLoading, isError, error } = useAsset(id);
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

  function handleStatusChange(status: 'IN_USE' | 'IDLE') {
    if (!asset) return;
    updateMutation.mutate({ id: asset.id, input: { status } });
  }

  const isDisposed = Boolean(asset?.disposalJournalEntryId);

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
                  <h1 className="text-xl font-semibold text-foreground">{asset.name}</h1>
                  <Badge variant={STATUS_BADGE_VARIANT[asset.status]}>
                    {STATUS_LABELS[asset.status]}
                  </Badge>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {CATEGORY_LABELS[asset.category]} · purchased{' '}
                  {new Date(asset.purchaseDate).toLocaleDateString()}
                </p>
                {asset.notes && <p className="mt-1 text-sm text-muted-foreground">{asset.notes}</p>}
              </div>
              <div className="flex items-center gap-2">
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

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <StatCard label="Cost" value={formatMoney(asset.cost)} />
              {isDisposed && (
                <StatCard
                  label="Disposal Proceeds"
                  value={formatMoney(asset.disposalProceeds ?? '0.00')}
                />
              )}
            </div>

            {!isDisposed && (
              <div className="space-y-1.5 max-w-xs">
                <Label htmlFor="asset-status-select">Status</Label>
                <Select
                  id="asset-status-select"
                  value={asset.status}
                  onChange={(e) => handleStatusChange(e.target.value as 'IN_USE' | 'IDLE')}
                  disabled={updateMutation.isPending}
                >
                  <option value="IN_USE">In Use</option>
                  <option value="IDLE">Idle</option>
                </Select>
              </div>
            )}

            <div className="space-y-2">
              <h2 className="text-sm font-medium text-foreground">Tags</h2>
              <EntityTagPicker entityType="asset" entityId={asset.id} />
            </div>

            <div className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground">Ledger</h2>
              <p className="text-sm text-muted-foreground">
                Acquisition:{' '}
                <Link
                  to={`/journal/${asset.acquisitionJournalEntryId}`}
                  className="hover:underline"
                >
                  View entry
                </Link>
              </p>
              {isDisposed && (
                <p className="text-sm text-muted-foreground">
                  Disposal:{' '}
                  <Link to={`/journal/${asset.disposalJournalEntryId}`} className="hover:underline">
                    View entry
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
              `${asset.name} will no longer appear in the active register, but its ledger ` +
              'history stays exactly as it is, permanently (DL-01 soft-delete).' +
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

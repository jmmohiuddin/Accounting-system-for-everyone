import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Boxes, Plus } from 'lucide-react';
import type { AssetClass, AssetStatus } from '@nfos/shared';
import { useAssetCategories, useAssets, useTags } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { EmptyState } from '@/components/empty-state.js';
import { Badge } from '@/components/ui/badge.js';
import { Select } from '@/components/ui/select.js';
import { Label } from '@/components/ui/label.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatMoney } from '@/lib/format-money.js';
import { CreateAssetDialog } from '@/components/assets/create-asset-dialog.js';

export const STATUS_LABELS: Record<AssetStatus, string> = {
  ACTIVE: 'Active',
  FULLY_DEPRECIATED: 'Fully written off',
  DISPOSED: 'Disposed',
};

export const STATUS_BADGE_VARIANT: Record<
  AssetStatus,
  'outline' | 'secondary' | 'success' | 'destructive'
> = {
  ACTIVE: 'outline',
  FULLY_DEPRECIATED: 'secondary',
  DISPOSED: 'destructive',
};

const CLASS_LABELS: Record<AssetClass, string> = {
  TANGIBLE: 'Things you can touch',
  INTANGIBLE: 'Patents, software, licences',
};

function AssetsSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Assets">
      {Array.from({ length: 4 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

/**
 * Company Asset Register (Architecture §13, founder decisions 2026-07-27),
 * with depreciation (M12) and the intangible register (M13).
 *
 * **Depreciation is no longer deferred**, so this page no longer says
 * assets are held at cost — the previous copy stated that outright, and
 * leaving it would have been the page telling a founder something the
 * ledger had stopped doing.
 *
 * What the table cannot show, and deliberately does not guess at: NET BOOK
 * VALUE. That figure is `cost − accumulated depreciation`, accumulated
 * depreciation is read per asset FROM THE LEDGER, and a list of forty
 * assets would be forty ledger aggregations. The cost is shown, and the
 * asset's own page shows the book value with the schedule behind it. A
 * column filled with a plausible-looking cost labelled "value" would be
 * worse than a column that is not there.
 */
export function AssetsPage() {
  const [assetClass, setAssetClass] = useState<AssetClass | ''>('');
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState<AssetStatus | ''>('');
  const [tagId, setTagId] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const { data, isLoading, isError, error } = useAssets({
    assetClass: assetClass || undefined,
    categoryId: categoryId || undefined,
    status: status || undefined,
    tagId: tagId || undefined,
  });
  const categories = useAssetCategories();
  const tags = useTags(false);

  const hasAnyAssets = (data?.length ?? 0) > 0;
  const hasActiveFilters = Boolean(assetClass || categoryId || status || tagId);

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Assets</h1>
          <p className="text-sm text-muted-foreground">
            Everything the business owns and keeps, and how much of it has been written off so far.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline">
            <Link to="/reports/asset-schedule">Asset schedule</Link>
          </Button>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Acquire Asset
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5">
          <Label htmlFor="asset-class-filter">Kind</Label>
          <Select
            id="asset-class-filter"
            value={assetClass}
            onChange={(e) => {
              setAssetClass(e.target.value as AssetClass | '');
              // The category list is filtered by kind, so a category that
              // no longer applies must not stay silently selected —
              // together they would return nothing and look like an empty
              // register.
              setCategoryId('');
            }}
          >
            <option value="">Everything</option>
            {(Object.keys(CLASS_LABELS) as AssetClass[]).map((c) => (
              <option key={c} value={c}>
                {CLASS_LABELS[c]}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="asset-category-filter">Category</Label>
          <Select
            id="asset-category-filter"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
          >
            <option value="">All categories</option>
            {(categories.data ?? [])
              .filter((c) => !assetClass || c.assetClass === assetClass)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="asset-status-filter">Status</Label>
          <Select
            id="asset-status-filter"
            value={status}
            onChange={(e) => setStatus(e.target.value as AssetStatus | '')}
          >
            <option value="">All statuses</option>
            {(Object.keys(STATUS_LABELS) as AssetStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="asset-tag-filter">Tag</Label>
          <Select id="asset-tag-filter" value={tagId} onChange={(e) => setTagId(e.target.value)}>
            <option value="">All tags</option>
            {(tags.data ?? []).map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<AssetsSkeleton />}
      >
        {!hasAnyAssets && !hasActiveFilters && (
          <EmptyState
            icon={Boxes}
            title="No assets yet"
            description="Acquire an asset to start tracking the Company Asset Register."
            actionLabel="Acquire Asset"
            onAction={() => setCreateOpen(true)}
          />
        )}
        {!hasAnyAssets && hasActiveFilters && (
          <p className="text-sm text-muted-foreground">No assets match these filters.</p>
        )}
        {hasAnyAssets && data && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Number</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Purchased</TableHead>
                <TableHead>Cost</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((asset) => (
                <TableRow key={asset.id}>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {asset.assetNumber}
                  </TableCell>
                  <TableCell>
                    <Link to={`/assets/${asset.id}`} className="font-medium hover:underline">
                      {asset.name}
                    </Link>
                    {!asset.inUse && asset.status !== 'DISPOSED' && (
                      <span className="ml-2 text-xs text-muted-foreground">(not in use)</span>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{asset.categoryName}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {new Date(asset.purchaseDate).toLocaleDateString()}
                  </TableCell>
                  <TableCell>{formatMoney(asset.cost)}</TableCell>
                  <TableCell>
                    <Badge variant={STATUS_BADGE_VARIANT[asset.status]}>
                      {STATUS_LABELS[asset.status]}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </QueryBoundary>

      <CreateAssetDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}

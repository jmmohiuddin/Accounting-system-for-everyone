import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Boxes, Plus } from 'lucide-react';
import type { AssetCategory, AssetStatus } from '@nfos/shared';
import { useAssets, useTags } from '@/query';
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
 * Company Asset Register (Architecture §13, founder decisions
 * 2026-07-27). V1 scope: acquisition, disposal, status, classification,
 * tags, search. Depreciation is explicitly deferred — every asset is
 * held at cost. Searchable by tag (§13.5) via the server-side `tagId`
 * filter, same as category/status.
 */
export function AssetsPage() {
  const [category, setCategory] = useState<AssetCategory | ''>('');
  const [status, setStatus] = useState<AssetStatus | ''>('');
  const [tagId, setTagId] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const { data, isLoading, isError, error } = useAssets({
    category: category || undefined,
    status: status || undefined,
    tagId: tagId || undefined,
  });
  const tags = useTags(false);

  const hasAnyAssets = (data?.length ?? 0) > 0;
  const hasActiveFilters = Boolean(category || status || tagId);

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Assets</h1>
          <p className="text-sm text-muted-foreground">
            Every asset is held at cost — depreciation is not tracked in this version.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Acquire Asset
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="asset-category-filter">Category</Label>
          <Select
            id="asset-category-filter"
            value={category}
            onChange={(e) => setCategory(e.target.value as AssetCategory | '')}
          >
            <option value="">All categories</option>
            {(Object.keys(CATEGORY_LABELS) as AssetCategory[]).map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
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
                  <TableCell>
                    <Link to={`/assets/${asset.id}`} className="font-medium hover:underline">
                      {asset.name}
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {CATEGORY_LABELS[asset.category]}
                  </TableCell>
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

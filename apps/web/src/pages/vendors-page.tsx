import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Plus } from 'lucide-react';
import { useVendors } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { EmptyState } from '@/components/empty-state.js';
import { Badge } from '@/components/ui/badge.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { CreateVendorDialog } from '@/components/vendors/create-vendor-dialog.js';

function VendorsSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Vendors">
      {Array.from({ length: 4 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

/**
 * Vendor Due (Architecture §14.2, founder decisions 2026-07-23). V1
 * minimal scope: Vendors, Bills, Bill Lines, Payments only.
 */
export function VendorsPage() {
  const { data, isLoading, isError, error } = useVendors();
  const [createOpen, setCreateOpen] = useState(false);
  const hasAnyVendors = (data?.length ?? 0) > 0;

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Vendors</h1>
          <p className="text-sm text-muted-foreground">
            Vendor Due is always derived live from bills and payments — never manually maintained.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          New Vendor
        </Button>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<VendorsSkeleton />}
      >
        {!hasAnyVendors && (
          <EmptyState
            icon={Building2}
            title="No vendors yet"
            description="Add a vendor to start billing and tracking Vendor Due."
            actionLabel="New Vendor"
            onAction={() => setCreateOpen(true)}
          />
        )}
        {hasAnyVendors && data && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((vendor) => (
                <TableRow key={vendor.id}>
                  <TableCell>
                    <Link to={`/vendors/${vendor.id}`} className="font-medium hover:underline">
                      {vendor.name}
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {vendor.contactInfo ?? '—'}
                  </TableCell>
                  <TableCell>
                    {vendor.archivedAt ? (
                      <Badge variant="secondary">Archived</Badge>
                    ) : (
                      <Badge variant="outline">Active</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </QueryBoundary>

      <CreateVendorDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}

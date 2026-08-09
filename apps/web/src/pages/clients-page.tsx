import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search, Users } from 'lucide-react';
import { useClients, useSearchClients } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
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
import { CreateClientDialog } from '@/components/clients/create-client-dialog.js';

function ClientsSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Clients">
      {Array.from({ length: 4 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

/**
 * Client Due (Architecture §14.1, founder decisions 2026-07-23). V1
 * minimal scope: Clients, Invoices, Invoice Lines, Receipts only.
 */
export function ClientsPage() {
  const [query, setQuery] = useState('');
  const isSearching = query.trim().length > 0;
  const clients = useClients();
  const search = useSearchClients(query);
  const [createOpen, setCreateOpen] = useState(false);

  const { data, isLoading, isError, error } = isSearching ? search : clients;
  const hasAnyClients = (data?.length ?? 0) > 0;

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Clients</h1>
          <p className="text-sm text-muted-foreground">
            Client Due is always derived live from invoices and receipts — never manually
            maintained.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          New Client
        </Button>
      </div>

      <div className="relative max-w-sm">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by ID, name, company, phone, or email"
          className="pl-9"
          aria-label="Search clients"
        />
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<ClientsSkeleton />}
      >
        {!hasAnyClients && !isSearching && (
          <EmptyState
            icon={Users}
            title="No clients yet"
            description="Add a client to start invoicing and tracking Client Due."
            actionLabel="New Client"
            onAction={() => setCreateOpen(true)}
          />
        )}
        {!hasAnyClients && isSearching && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No clients match "{query}".
          </p>
        )}
        {hasAnyClients && data && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Company</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((client) => (
                <TableRow key={client.id}>
                  <TableCell>
                    <Link to={`/clients/${client.id}`} className="font-medium hover:underline">
                      {client.name}
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {client.companyName ?? '—'}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {[client.phone, client.email].filter(Boolean).join(' · ') ||
                      client.contactInfo ||
                      '—'}
                  </TableCell>
                  <TableCell>
                    {client.archivedAt ? (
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

      <CreateClientDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}

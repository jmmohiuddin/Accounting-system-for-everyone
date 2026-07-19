import { useState } from 'react';
import { Plus, Tag as TagIcon } from 'lucide-react';
import type { TagDto } from '@nfos/shared';
import { useArchiveTag, useTags } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { EmptyState } from '@/components/empty-state.js';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.js';
import { TagTable } from '@/components/tags/tag-table.js';
import { CreateTagDialog } from '@/components/tags/create-tag-dialog.js';
import { RenameTagDialog } from '@/components/tags/rename-tag-dialog.js';
import { useNotify } from '@/providers';

function TagsSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Tags">
      {Array.from({ length: 4 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

/**
 * Tag vocabulary management (Architecture §20). Shows every tag, active
 * and archived, with no separate filter — the vocabulary is small by
 * design (TAG-02's own suggested starter set is 8) and each row already
 * carries its own status badge. Attaching a tag to a specific record is
 * a different surface (EntityTagPicker, apps/web/src/components/tags/) —
 * this page only manages the vocabulary itself.
 */
export function TagsPage() {
  const { data, isLoading, isError, error } = useTags(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<TagDto | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<TagDto | null>(null);
  const archiveMutation = useArchiveTag();
  const notify = useNotify();

  const hasAnyTags = (data?.length ?? 0) > 0;

  function handleConfirmArchive() {
    if (!archiveTarget) return;
    archiveMutation.mutate(archiveTarget.id, {
      onSuccess: () => {
        notify.notifySuccess(
          'Archived',
          `"${archiveTarget.name}" no longer appears as a pick for new tagging.`,
        );
        archiveMutation.reset();
        setArchiveTarget(null);
      },
    });
  }

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Tags</h1>
          <p className="text-sm text-muted-foreground">
            Free-form, founder-defined labels — distinct from the mandatory accounting Category.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          New Tag
        </Button>
      </div>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<TagsSkeleton />}
      >
        {!hasAnyTags && (
          <EmptyState
            icon={TagIcon}
            title="No tags yet"
            description="Create a tag to start building a vocabulary for fast search and filtering across the Timeline, Reports, and future record types."
            actionLabel="New Tag"
            onAction={() => setCreateOpen(true)}
          />
        )}
        {hasAnyTags && data && (
          <TagTable tags={data} onRename={setRenameTarget} onArchive={setArchiveTarget} />
        )}
      </QueryBoundary>

      <CreateTagDialog open={createOpen} onOpenChange={setCreateOpen} />

      {renameTarget && (
        <RenameTagDialog
          tag={renameTarget}
          open={Boolean(renameTarget)}
          onOpenChange={(open) => {
            if (!open) setRenameTarget(null);
          }}
        />
      )}

      {archiveTarget && (
        <ConfirmDialog
          open={Boolean(archiveTarget)}
          onOpenChange={(open) => {
            if (!open) {
              setArchiveTarget(null);
              archiveMutation.reset();
            }
          }}
          title="Archive this tag?"
          description={
            `"${archiveTarget.name}" will no longer appear as a pick for tagging new records, but every ` +
            'record it is already attached to keeps it, permanently visible in historical search ' +
            '(DL-01 soft-delete).' +
            (archiveMutation.isError
              ? ` ${
                  archiveMutation.error instanceof Error
                    ? archiveMutation.error.message
                    : 'Could not archive this tag.'
                }`
              : '')
          }
          confirmLabel="Archive tag"
          destructive
          loading={archiveMutation.isPending}
          onConfirm={handleConfirmArchive}
        />
      )}
    </div>
  );
}

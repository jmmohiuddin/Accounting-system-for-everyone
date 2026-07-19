import { useMemo, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { useAttachTag, useDetachTag, useEntityTags, useTags } from '@/query';
import { useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import { Select } from '@/components/ui/select.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { queryKeys } from '@/query/keys.js';

export interface EntityTagPickerProps {
  /** Free-form (e.g. "money-account"). Not validated against a fixed
   * list — any string a future module chooses is valid. */
  entityType: string;
  entityId: string;
}

/**
 * The generic, reusable tag-attachment widget (Architecture §20) — shows
 * every tag currently attached to one entity as a removable chip, plus a
 * picker to attach another. Built to be dropped into any future entity
 * detail page (Company Asset Register, Documents Vault, Client/Vendor
 * Due, ...) by passing that entity's own `entityType`/`entityId`; nothing
 * in this component is specific to any one of them. No current page in
 * this app renders it yet — none of those modules exist — so it is
 * exercised directly by its own test until one does.
 */
export function EntityTagPicker({ entityType, entityId }: EntityTagPickerProps) {
  const attached = useEntityTags(entityType, entityId);
  const allTags = useTags(false);
  const attachMutation = useAttachTag();
  const detachMutation = useDetachTag();
  const queryClient = useQueryClient();
  const [selectedTagId, setSelectedTagId] = useState('');

  const attachedTagIds = useMemo(
    () => new Set((attached.data ?? []).map((a) => a.tagId)),
    [attached.data],
  );
  const availableToAttach = useMemo(
    () => (allTags.data ?? []).filter((tag) => !attachedTagIds.has(tag.id)),
    [allTags.data, attachedTagIds],
  );

  function handleAttach(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedTagId) return;
    attachMutation.mutate(
      { tagId: selectedTagId, entityType, entityId },
      { onSuccess: () => setSelectedTagId('') },
    );
  }

  function handleDetach(entityTagId: string) {
    detachMutation.mutate(entityTagId, {
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.tags.forEntity(entityType, entityId),
        });
      },
    });
  }

  if (attached.isLoading) {
    return <Skeleton className="h-8 w-48" />;
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5" role="list" aria-label="Tags">
        {(attached.data ?? []).length === 0 && (
          <span className="text-sm text-muted-foreground">No tags yet.</span>
        )}
        {(attached.data ?? []).map((attachment) => (
          <Badge
            key={attachment.id}
            role="listitem"
            variant={attachment.tag.archivedAt ? 'secondary' : 'default'}
            className="gap-1 pr-1"
          >
            {attachment.tag.name}
            <button
              type="button"
              aria-label={`Remove tag ${attachment.tag.name}`}
              className="rounded-full p-0.5 hover:bg-black/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => handleDetach(attachment.id)}
              disabled={detachMutation.isPending}
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </Badge>
        ))}
      </div>

      {availableToAttach.length > 0 && (
        <form onSubmit={handleAttach} className="flex items-center gap-2">
          <Select
            aria-label="Attach a tag"
            value={selectedTagId}
            onChange={(e) => setSelectedTagId(e.target.value)}
            className="h-8 w-48 text-xs"
          >
            <option value="">Attach a tag…</option>
            {availableToAttach.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
          </Select>
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={!selectedTagId || attachMutation.isPending}
          >
            {attachMutation.isPending ? 'Adding…' : 'Add'}
          </Button>
        </form>
      )}
    </div>
  );
}

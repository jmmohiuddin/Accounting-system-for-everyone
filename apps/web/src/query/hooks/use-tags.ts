import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { tagsApi } from '@/api';
import { queryKeys } from '../keys.js';

export function useTags(includeArchived = false) {
  return useQuery({
    queryKey: queryKeys.tags.list(includeArchived),
    queryFn: () => tagsApi.listTags(includeArchived),
  });
}

export function useTag(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.tags.detail(id ?? ''),
    queryFn: () => tagsApi.getTag(id!),
    enabled: Boolean(id),
  });
}

export function useCreateTag() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => tagsApi.createTag(name),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tags'] });
    },
  });
}

export function useRenameTag() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => tagsApi.renameTag(id, name),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tags'] });
    },
  });
}

export function useArchiveTag() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => tagsApi.archiveTag(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tags'] });
    },
  });
}

/**
 * Generic — any entityType. This is the read side of the shared tagging
 * infrastructure future modules (Company Asset Register, Documents Vault,
 * Client/Vendor Due, ...) call with their own entityType; none of them
 * exist yet, so nothing in this app calls this hook today except its own
 * test and the EntityTagPicker component it's built for.
 */
export function useEntityTags(entityType: string, entityId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.tags.forEntity(entityType, entityId ?? ''),
    queryFn: () => tagsApi.listTagsForEntity(entityType, entityId!),
    enabled: Boolean(entityId),
  });
}

export function useAttachTag() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { tagId: string; entityType: string; entityId: string }) =>
      tagsApi.attachTag(input),
    onSuccess: (_data, { entityType, entityId }) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.tags.forEntity(entityType, entityId),
      });
    },
  });
}

/**
 * This hook alone doesn't know which entity the detached attachment
 * belonged to (only its `entityTagId`), so it invalidates broadly here;
 * a caller that already has `entityType`/`entityId` in scope (e.g.
 * EntityTagPicker) can invalidate the narrower `queryKeys.tags.forEntity`
 * key too, via its own call-site `onSuccess`.
 */
export function useDetachTag() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (entityTagId: string) => tagsApi.detachTag(entityTagId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tags'] });
    },
  });
}

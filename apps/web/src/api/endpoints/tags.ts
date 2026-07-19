import type { EntityTagDto, TagDto } from '@nfos/shared';
import { request } from '../http.js';

export function listTags(includeArchived = false): Promise<TagDto[]> {
  return request<TagDto[]>('/tags', { query: { includeArchived } });
}

export function getTag(id: string): Promise<TagDto> {
  return request<TagDto>(`/tags/${id}`);
}

export function createTag(name: string): Promise<TagDto> {
  return request<TagDto>('/tags', { method: 'POST', body: { name } });
}

export function renameTag(id: string, name: string): Promise<TagDto> {
  return request<TagDto>(`/tags/${id}`, { method: 'PATCH', body: { name } });
}

export function archiveTag(id: string): Promise<void> {
  return request<void>(`/tags/${id}/archive`, { method: 'POST' });
}

/** Generic entity attachment — any entityType, ready for future modules
 * (Company Asset Register, Documents Vault, Client/Vendor Due, ...) to
 * call with their own entityType, never a per-module SDK function. Each
 * result carries both the attachment's own id (for detach) and the tag's
 * own details (for rendering), so a picker never needs a second lookup. */
export function listTagsForEntity(entityType: string, entityId: string): Promise<EntityTagDto[]> {
  return request<EntityTagDto[]>(`/tags/entities/${entityType}/${entityId}`);
}

export function attachTag(input: {
  tagId: string;
  entityType: string;
  entityId: string;
}): Promise<EntityTagDto> {
  return request<EntityTagDto>('/tags/entities', { method: 'POST', body: input });
}

export function detachTag(entityTagId: string): Promise<void> {
  return request<void>(`/tags/entities/${entityTagId}`, { method: 'DELETE' });
}

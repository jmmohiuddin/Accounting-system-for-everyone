import type { Tag } from '@prisma/client';
import type { EntityTagDto, TagDto } from '@nfos/shared';
import type { EntityTagWithTag } from '../repositories/entity-tag-repository/types.js';
import { toIsoString } from './common.js';

export type { TagDto, EntityTagDto };

export function toTagDto(tag: Tag): TagDto {
  return {
    id: tag.id,
    name: tag.name,
    archivedAt: tag.archivedAt ? toIsoString(tag.archivedAt) : null,
  };
}

export function toEntityTagDto(entityTag: EntityTagWithTag): EntityTagDto {
  return {
    id: entityTag.id,
    tagId: entityTag.tagId,
    entityType: entityTag.entityType,
    entityId: entityTag.entityId,
    tag: toTagDto(entityTag.tag),
  };
}

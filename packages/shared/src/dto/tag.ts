import type { IsoDateString } from '../common.js';

export interface TagDto {
  id: string;
  name: string;
  archivedAt: IsoDateString | null;
}

/** One attachment record (tag <-> entity), with the tag's own details
 * nested so a picker UI can render a chip (name, archived status) and
 * still have the attachment's own `id` on hand for a detach call, without
 * a second lookup. `entityType` is free-form (see
 * apps/api/prisma/schema.prisma's EntityTag model), not a closed union,
 * so a future module's entity type never requires a shared-package
 * change. */
export interface EntityTagDto {
  id: string;
  tagId: string;
  entityType: string;
  entityId: string;
  tag: TagDto;
}

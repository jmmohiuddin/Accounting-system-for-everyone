import type { Tag } from '@prisma/client';
import type { EntityTagWithTag } from '../../repositories/entity-tag-repository/types.js';
import type { AttachTagInput, CreateTagInput, RenameTagInput } from './schemas.js';

/**
 * Tags (Architecture §20): a free-form, founder-defined vocabulary
 * (TAG-01) plus a generic attach/detach mechanism any future entity type
 * can use without this service ever knowing what that entity is.
 *
 * Deliberately entity-agnostic — no method here takes a "money account"
 * or an "asset", only a plain `entityType` string. This is the shared
 * infrastructure Company Asset Register, Documents Vault, and
 * Client/Vendor Due are all expected to call into once built (none of
 * them exist yet); adding a new taggable module should never require a
 * change to this service.
 */
export interface TagService {
  create(input: CreateTagInput): Promise<Tag>;
  list(includeArchived?: boolean): Promise<Tag[]>;
  getById(id: string): Promise<Tag>;
  rename(id: string, input: RenameTagInput): Promise<Tag>;
  archive(id: string): Promise<void>;

  attach(input: AttachTagInput): Promise<EntityTagWithTag>;
  detach(id: string): Promise<void>;
  listAttachmentsForEntity(entityType: string, entityId: string): Promise<EntityTagWithTag[]>;
}

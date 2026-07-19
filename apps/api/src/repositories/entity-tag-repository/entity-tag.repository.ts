import type { EntityTag } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { CreateEntityTagData, EntityTagRepository, EntityTagWithTag } from './types.js';

export class PrismaEntityTagRepository implements EntityTagRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async attach(data: CreateEntityTagData): Promise<EntityTagWithTag> {
    return this.db.entityTag.create({ data, include: { tag: true } });
  }

  async findAttachment(
    tagId: string,
    entityType: string,
    entityId: string,
  ): Promise<EntityTag | null> {
    return this.db.entityTag.findUnique({
      where: { tagId_entityType_entityId: { tagId, entityType, entityId } },
    });
  }

  async findById(id: string): Promise<EntityTag | null> {
    return this.db.entityTag.findUnique({ where: { id } });
  }

  async detach(id: string): Promise<void> {
    await this.db.entityTag.delete({ where: { id } });
  }

  /** All attachments for this entity, including ones pointing at a
   * now-archived tag — an entity's own tag list is a historical record
   * (DL-03), not just an active pick-list; archived-tag attachments still
   * show here, just excluded from the "attach a tag" picker
   * (TagRepository.findMany() without includeArchived handles that
   * separately). */
  async listAttachmentsForEntity(
    entityType: string,
    entityId: string,
  ): Promise<EntityTagWithTag[]> {
    return this.db.entityTag.findMany({
      where: { entityType, entityId },
      include: { tag: true },
      orderBy: { createdAt: 'asc' },
    });
  }
}

export const entityTagRepository = new PrismaEntityTagRepository();

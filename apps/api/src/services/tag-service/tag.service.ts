import type { Tag } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { ConflictError, NotFoundError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { entityTagRepository } from '../../repositories/entity-tag-repository/entity-tag.repository.js';
import type {
  EntityTagRepository,
  EntityTagWithTag,
} from '../../repositories/entity-tag-repository/types.js';
import { tagRepository } from '../../repositories/tag-repository/tag.repository.js';
import type { TagRepository } from '../../repositories/tag-repository/types.js';
import {
  AttachTagSchema,
  CreateTagSchema,
  RenameTagSchema,
  type AttachTagInput,
  type CreateTagInput,
  type RenameTagInput,
} from './schemas.js';
import type { TagService } from './types.js';

/**
 * See types.ts for why this stays entity-agnostic. `archive` is
 * deliberately unconditional here, matching MoneyAccountServiceImpl's own
 * documented reasoning: whether an archive needs dual confirmation is a
 * BR-07/BR-08 classification decision for the API/Confirmation layer, not
 * this service.
 */
export class TagServiceImpl implements TagService {
  constructor(
    private readonly tags: TagRepository = tagRepository,
    private readonly entityTags: EntityTagRepository = entityTagRepository,
    private readonly events: EventPublisher = eventBus,
  ) {}

  async create(input: CreateTagInput): Promise<Tag> {
    const parsed = CreateTagSchema.parse(input);
    const existing = await this.tags.findByName(parsed.name);
    if (existing) {
      throw new ConflictError(`A tag named "${parsed.name}" already exists`);
    }
    const tag = await this.tags.create({ id: generateId(), name: parsed.name });
    this.events.publish(createEvent('tag.created', { tagId: tag.id, name: tag.name }));
    return tag;
  }

  async list(includeArchived = false): Promise<Tag[]> {
    return this.tags.findMany({ includeArchived });
  }

  async getById(id: string): Promise<Tag> {
    const tag = await this.tags.findById(id);
    if (!tag) {
      throw new NotFoundError(`Tag ${id} does not exist`);
    }
    return tag;
  }

  async rename(id: string, input: RenameTagInput): Promise<Tag> {
    const parsed = RenameTagSchema.parse(input);
    const existing = await this.tags.findById(id);
    if (!existing) {
      throw new NotFoundError(`Tag ${id} does not exist`);
    }
    if (parsed.name !== existing.name) {
      const nameTaken = await this.tags.findByName(parsed.name);
      if (nameTaken) {
        throw new ConflictError(`A tag named "${parsed.name}" already exists`);
      }
    }
    const tag = await this.tags.rename(id, parsed.name);
    this.events.publish(createEvent('tag.renamed', { tagId: tag.id, name: tag.name }));
    return tag;
  }

  async archive(id: string): Promise<void> {
    const existing = await this.tags.findById(id);
    if (!existing) {
      throw new NotFoundError(`Tag ${id} does not exist`);
    }
    await this.tags.archive(id);
    this.events.publish(createEvent('tag.archived', { tagId: id }));
  }

  async attach(input: AttachTagInput): Promise<EntityTagWithTag> {
    const parsed = AttachTagSchema.parse(input);
    const tag = await this.tags.findById(parsed.tagId);
    if (!tag) {
      throw new NotFoundError(`Tag ${parsed.tagId} does not exist`);
    }
    const existing = await this.entityTags.findAttachment(
      parsed.tagId,
      parsed.entityType,
      parsed.entityId,
    );
    if (existing) {
      throw new ConflictError(
        `Tag "${tag.name}" is already attached to ${parsed.entityType} ${parsed.entityId}`,
      );
    }
    const attachment = await this.entityTags.attach({
      id: generateId(),
      tagId: parsed.tagId,
      entityType: parsed.entityType,
      entityId: parsed.entityId,
    });
    this.events.publish(
      createEvent('tag.attached', {
        entityTagId: attachment.id,
        tagId: parsed.tagId,
        entityType: parsed.entityType,
        entityId: parsed.entityId,
      }),
    );
    return attachment;
  }

  async detach(id: string): Promise<void> {
    const attachment = await this.entityTags.findById(id);
    if (!attachment) {
      throw new NotFoundError(`Tag attachment ${id} does not exist`);
    }
    await this.entityTags.detach(id);
    this.events.publish(
      createEvent('tag.detached', {
        entityTagId: id,
        tagId: attachment.tagId,
        entityType: attachment.entityType,
        entityId: attachment.entityId,
      }),
    );
  }

  async listAttachmentsForEntity(
    entityType: string,
    entityId: string,
  ): Promise<EntityTagWithTag[]> {
    return this.entityTags.listAttachmentsForEntity(entityType, entityId);
  }
}

export const tagService = new TagServiceImpl();

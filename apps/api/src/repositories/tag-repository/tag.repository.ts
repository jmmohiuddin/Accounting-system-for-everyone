import type { Tag } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { CreateTagData, TagListFilter, TagRepository } from './types.js';

export class PrismaTagRepository implements TagRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateTagData): Promise<Tag> {
    return this.db.tag.create({ data });
  }

  async findMany(filter: TagListFilter = {}): Promise<Tag[]> {
    return this.db.tag.findMany({
      where: filter.includeArchived ? {} : { archivedAt: null },
      orderBy: { name: 'asc' },
    });
  }

  async findById(id: string): Promise<Tag | null> {
    return this.db.tag.findUnique({ where: { id } });
  }

  async findByName(name: string): Promise<Tag | null> {
    return this.db.tag.findUnique({ where: { name } });
  }

  async archive(id: string): Promise<void> {
    await this.db.tag.update({ where: { id }, data: { archivedAt: new Date() } });
  }

  async rename(id: string, name: string): Promise<Tag> {
    return this.db.tag.update({ where: { id }, data: { name } });
  }
}

export const tagRepository = new PrismaTagRepository();

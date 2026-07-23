import type { Client } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  ClientListFilter,
  ClientRepository,
  CreateClientData,
  UpdateClientData,
} from './types.js';

export class PrismaClientRepository implements ClientRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateClientData): Promise<Client> {
    return this.db.client.create({ data });
  }

  async findMany(filter: ClientListFilter = {}): Promise<Client[]> {
    return this.db.client.findMany({
      where: filter.includeArchived ? {} : { archivedAt: null },
      orderBy: { name: 'asc' },
    });
  }

  async findById(id: string): Promise<Client | null> {
    return this.db.client.findUnique({ where: { id } });
  }

  async update(id: string, data: UpdateClientData): Promise<Client> {
    return this.db.client.update({ where: { id }, data });
  }

  async archive(id: string): Promise<void> {
    await this.db.client.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}

export const clientRepository = new PrismaClientRepository();

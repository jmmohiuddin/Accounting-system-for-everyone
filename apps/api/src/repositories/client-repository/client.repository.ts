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

  async search(query: string): Promise<Client[]> {
    const q = query.trim();
    if (!q) {
      return [];
    }
    // A plain `=` comparison against a `@db.Uuid` column throws (not a
    // safe no-match) when the operand isn't valid UUID syntax -- so the id
    // clause is only ever included once `q` already looks like one,
    // instead of guarding with a try/catch around the whole query.
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(q);
    return this.db.client.findMany({
      where: {
        archivedAt: null,
        OR: [
          ...(isUuid ? [{ id: q }] : []),
          { name: { contains: q, mode: 'insensitive' } },
          { companyName: { contains: q, mode: 'insensitive' } },
          { phone: { contains: q, mode: 'insensitive' } },
          { email: { contains: q, mode: 'insensitive' } },
        ],
      },
      orderBy: { name: 'asc' },
      take: 25,
    });
  }
}

export const clientRepository = new PrismaClientRepository();

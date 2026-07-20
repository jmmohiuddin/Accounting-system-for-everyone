import type { AuditEvent, Prisma } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  AuditEventCreateData,
  AuditEventListFilters,
  AuditEventPage,
  AuditEventPaginationOptions,
  AuditEventRepository,
} from './types.js';

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

export class PrismaAuditEventRepository implements AuditEventRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async findLatest(): Promise<AuditEvent | null> {
    return this.db.auditEvent.findFirst({ orderBy: { sequence: 'desc' } });
  }

  async create(data: AuditEventCreateData): Promise<AuditEvent> {
    return this.db.auditEvent.create({
      data: { ...data, payload: data.payload as Prisma.InputJsonValue },
    });
  }

  async findById(id: string): Promise<AuditEvent | null> {
    return this.db.auditEvent.findUnique({ where: { id } });
  }

  async findMany(
    filters: AuditEventListFilters = {},
    pagination: AuditEventPaginationOptions = {},
  ): Promise<AuditEventPage> {
    const where = buildWhere(filters);
    const take = Math.min(pagination.limit ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);

    const events = await this.db.auditEvent.findMany({
      where,
      orderBy: [{ sequence: 'desc' }],
      take: take + 1,
      ...(pagination.cursor ? { cursor: { id: pagination.cursor }, skip: 1 } : {}),
    });

    const hasMore = events.length > take;
    const page = hasMore ? events.slice(0, take) : events;
    return { events: page, nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null };
  }

  async findAllOrderedBySequence(): Promise<AuditEvent[]> {
    return this.db.auditEvent.findMany({ orderBy: { sequence: 'asc' } });
  }

  async count(): Promise<number> {
    return this.db.auditEvent.count();
  }
}

function buildWhere(filters: AuditEventListFilters): Prisma.AuditEventWhereInput {
  const conditions: Prisma.AuditEventWhereInput[] = [];

  if (filters.entityType) {
    conditions.push({ entityType: filters.entityType });
  }
  if (filters.entityId) {
    conditions.push({ entityId: filters.entityId });
  }
  if (filters.eventType) {
    conditions.push({ eventType: filters.eventType });
  }
  if (filters.founderId) {
    conditions.push({ founderId: filters.founderId });
  }

  return conditions.length > 0 ? { AND: conditions } : {};
}

export const auditEventRepository = new PrismaAuditEventRepository();

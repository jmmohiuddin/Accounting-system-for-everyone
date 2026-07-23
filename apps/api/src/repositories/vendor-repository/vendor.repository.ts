import type { Vendor } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  CreateVendorData,
  UpdateVendorData,
  VendorListFilter,
  VendorRepository,
} from './types.js';

export class PrismaVendorRepository implements VendorRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateVendorData): Promise<Vendor> {
    return this.db.vendor.create({ data });
  }

  async findMany(filter: VendorListFilter = {}): Promise<Vendor[]> {
    return this.db.vendor.findMany({
      where: filter.includeArchived ? {} : { archivedAt: null },
      orderBy: { name: 'asc' },
    });
  }

  async findById(id: string): Promise<Vendor | null> {
    return this.db.vendor.findUnique({ where: { id } });
  }

  async update(id: string, data: UpdateVendorData): Promise<Vendor> {
    return this.db.vendor.update({ where: { id }, data });
  }

  async archive(id: string): Promise<void> {
    await this.db.vendor.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}

export const vendorRepository = new PrismaVendorRepository();

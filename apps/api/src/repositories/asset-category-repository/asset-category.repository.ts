import type { AssetCategory } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  AssetCategoryListFilter,
  AssetCategoryRepository,
  CreateAssetCategoryData,
  UpdateAssetCategoryData,
} from './types.js';

export class PrismaAssetCategoryRepository implements AssetCategoryRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateAssetCategoryData): Promise<AssetCategory> {
    return this.db.assetCategory.create({ data });
  }

  async findMany(filter: AssetCategoryListFilter = {}): Promise<AssetCategory[]> {
    return this.db.assetCategory.findMany({
      where: {
        ...(filter.includeArchived ? {} : { archivedAt: null }),
        ...(filter.assetClass ? { assetClass: filter.assetClass } : {}),
      },
      // Tangible before intangible, then alphabetical — the order the
      // register's own category filter renders in, so the API and the UI
      // agree without the UI re-sorting.
      orderBy: [{ assetClass: 'asc' }, { name: 'asc' }],
    });
  }

  async findById(id: string): Promise<AssetCategory | null> {
    return this.db.assetCategory.findUnique({ where: { id } });
  }

  async findByName(name: string): Promise<AssetCategory | null> {
    return this.db.assetCategory.findUnique({ where: { name } });
  }

  async update(id: string, data: UpdateAssetCategoryData): Promise<AssetCategory> {
    return this.db.assetCategory.update({ where: { id }, data });
  }

  async archive(id: string): Promise<void> {
    await this.db.assetCategory.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}

export const assetCategoryRepository = new PrismaAssetCategoryRepository();

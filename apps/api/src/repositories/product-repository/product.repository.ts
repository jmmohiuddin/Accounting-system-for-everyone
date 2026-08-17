import type { CostingMethod, Product, ProductCategory } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  CreateProductCategoryData,
  CreateProductData,
  ProductListFilter,
  ProductRepository,
  UpdateProductData,
} from './types.js';

export class PrismaProductRepository implements ProductRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateProductData): Promise<Product> {
    return this.db.product.create({
      data: {
        id: data.id,
        sku: data.sku,
        name: data.name,
        productType: data.productType,
        unitOfMeasure: data.unitOfMeasure,
        salePrice: data.salePrice ?? null,
        purchasePrice: data.purchasePrice ?? null,
        categoryId: data.categoryId ?? null,
        incomeAccountId: data.incomeAccountId,
        expenseAccountId: data.expenseAccountId,
        inventoryAccountId: data.inventoryAccountId ?? null,
        costingMethod: data.costingMethod ?? null,
        reorderLevel: data.reorderLevel ?? null,
        isSerialized: data.isSerialized,
        createdByFounderId: data.createdByFounderId,
      },
    });
  }

  async update(id: string, data: UpdateProductData): Promise<Product> {
    return this.db.product.update({
      where: { id },
      data: {
        ...(data.name === undefined ? {} : { name: data.name }),
        ...(data.unitOfMeasure === undefined ? {} : { unitOfMeasure: data.unitOfMeasure }),
        ...(data.salePrice === undefined ? {} : { salePrice: data.salePrice }),
        ...(data.purchasePrice === undefined ? {} : { purchasePrice: data.purchasePrice }),
        ...(data.categoryId === undefined ? {} : { categoryId: data.categoryId }),
        ...(data.reorderLevel === undefined ? {} : { reorderLevel: data.reorderLevel }),
      },
    });
  }

  async findById(id: string): Promise<Product | null> {
    return this.db.product.findUnique({ where: { id } });
  }

  async findBySku(sku: string): Promise<Product | null> {
    return this.db.product.findUnique({ where: { sku } });
  }

  async findMany(filter: ProductListFilter = {}): Promise<Product[]> {
    return this.db.product.findMany({
      where: {
        ...(filter.includeArchived ? {} : { archivedAt: null }),
        ...(filter.productType ? { productType: filter.productType } : {}),
        ...(filter.categoryId ? { categoryId: filter.categoryId } : {}),
        ...(filter.search
          ? {
              OR: [
                { name: { contains: filter.search, mode: 'insensitive' as const } },
                { sku: { contains: filter.search, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      },
      orderBy: { name: 'asc' },
    });
  }

  async findStockProducts(): Promise<Product[]> {
    return this.db.product.findMany({
      where: { archivedAt: null, productType: 'STOCK' },
      orderBy: { name: 'asc' },
    });
  }

  async archive(id: string): Promise<Product> {
    return this.db.product.update({ where: { id }, data: { archivedAt: new Date() } });
  }

  async unarchive(id: string): Promise<Product> {
    return this.db.product.update({ where: { id }, data: { archivedAt: null } });
  }

  async setCostingMethod(id: string, method: CostingMethod | null): Promise<Product> {
    return this.db.product.update({ where: { id }, data: { costingMethod: method } });
  }

  async createCategory(data: CreateProductCategoryData): Promise<ProductCategory> {
    return this.db.productCategory.create({
      data: { id: data.id, name: data.name, description: data.description ?? null },
    });
  }

  async findCategoryById(id: string): Promise<ProductCategory | null> {
    return this.db.productCategory.findUnique({ where: { id } });
  }

  async findCategories(includeArchived = false): Promise<ProductCategory[]> {
    return this.db.productCategory.findMany({
      where: includeArchived ? {} : { archivedAt: null },
      orderBy: { name: 'asc' },
    });
  }

  async archiveCategory(id: string): Promise<ProductCategory> {
    return this.db.productCategory.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}

export const productRepository = new PrismaProductRepository();

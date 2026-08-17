import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { runSerializableWrite } from '../shared/serializable-write.js';
import { PrismaJournalRepository } from '../journal-repository/journal.repository.js';
import { PrismaJournalLineRepository } from '../journal-line-repository/journal-line.repository.js';
import { PrismaProductRepository } from '../product-repository/product.repository.js';
import { PrismaInventoryLayerRepository } from '../inventory-layer-repository/inventory-layer.repository.js';
import { PrismaInventoryMovementRepository } from '../inventory-movement-repository/inventory-movement.repository.js';
import { PrismaStockCountRepository } from '../stock-count-repository/stock-count.repository.js';
import type { InventoryUnitOfWork, InventoryWriteContext } from './types.js';

export class PrismaInventoryUnitOfWork implements InventoryUnitOfWork {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async runSerializable<T>(fn: (ctx: InventoryWriteContext) => Promise<T>): Promise<T> {
    return runSerializableWrite(
      this.db,
      (tx) => ({
        journalRepository: new PrismaJournalRepository(tx),
        journalLineRepository: new PrismaJournalLineRepository(tx),
        productRepository: new PrismaProductRepository(tx),
        inventoryLayerRepository: new PrismaInventoryLayerRepository(tx),
        inventoryMovementRepository: new PrismaInventoryMovementRepository(tx),
        stockCountRepository: new PrismaStockCountRepository(tx),
      }),
      fn,
    );
  }
}

export const inventoryUnitOfWork = new PrismaInventoryUnitOfWork();

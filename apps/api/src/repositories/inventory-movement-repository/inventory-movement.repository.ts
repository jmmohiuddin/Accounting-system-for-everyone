import type { InventoryMovement, LayerConsumption } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  CreateInventoryMovementData,
  CreateLayerConsumptionData,
  InventoryMovementRepository,
  MovementListFilter,
} from './types.js';

export class PrismaInventoryMovementRepository implements InventoryMovementRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateInventoryMovementData): Promise<InventoryMovement> {
    return this.db.inventoryMovement.create({
      data: {
        id: data.id,
        productId: data.productId,
        movementDate: data.movementDate,
        movementType: data.movementType,
        quantity: data.quantity,
        unitCost: data.unitCost ?? null,
        totalCost: data.totalCost ?? null,
        costingMethod: data.costingMethod ?? null,
        inventorySystem: data.inventorySystem,
        journalEntryId: data.journalEntryId ?? null,
        revenueJournalEntryId: data.revenueJournalEntryId ?? null,
        sourceType: data.sourceType,
        sourceId: data.sourceId,
        note: data.note ?? null,
        createdByFounderId: data.createdByFounderId,
      },
    });
  }

  async createConsumptions(rows: CreateLayerConsumptionData[]): Promise<void> {
    if (rows.length === 0) return;
    await this.db.layerConsumption.createMany({ data: rows });
  }

  async findById(id: string): Promise<InventoryMovement | null> {
    return this.db.inventoryMovement.findUnique({ where: { id } });
  }

  async findMany(filter: MovementListFilter = {}): Promise<InventoryMovement[]> {
    return this.db.inventoryMovement.findMany({
      where: {
        ...(filter.productId ? { productId: filter.productId } : {}),
        ...(filter.movementType ? { movementType: filter.movementType } : {}),
        ...(filter.from || filter.to
          ? {
              movementDate: {
                ...(filter.from ? { gte: filter.from } : {}),
                ...(filter.to ? { lte: filter.to } : {}),
              },
            }
          : {}),
      },
      // Newest first: a stock history is read backwards from what just
      // happened. `createdAt` breaks the tie between two movements on the
      // same day so the order is stable across two reads.
      orderBy: [{ movementDate: 'desc' }, { createdAt: 'desc' }],
      ...(filter.limit ? { take: filter.limit } : {}),
    });
  }

  async findConsumptions(movementId: string): Promise<LayerConsumption[]> {
    return this.db.layerConsumption.findMany({
      where: { inventoryMovementId: movementId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async linkJournalEntries(
    id: string,
    data: { journalEntryId?: string; revenueJournalEntryId?: string },
  ): Promise<InventoryMovement> {
    return this.db.inventoryMovement.update({
      where: { id },
      data: {
        ...(data.journalEntryId === undefined ? {} : { journalEntryId: data.journalEntryId }),
        ...(data.revenueJournalEntryId === undefined
          ? {}
          : { revenueJournalEntryId: data.revenueJournalEntryId }),
      },
    });
  }
}

export const inventoryMovementRepository = new PrismaInventoryMovementRepository();

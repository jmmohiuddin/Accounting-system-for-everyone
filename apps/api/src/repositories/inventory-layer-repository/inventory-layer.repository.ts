import { Prisma, type InventoryLayer } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type {
  ConsumeLayerData,
  CreateInventoryLayerData,
  InventoryLayerRepository,
  LayerValuationRow,
} from './types.js';

export class PrismaInventoryLayerRepository implements InventoryLayerRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreateInventoryLayerData): Promise<InventoryLayer> {
    return this.db.inventoryLayer.create({
      data: {
        id: data.id,
        productId: data.productId,
        acquiredAt: data.acquiredAt,
        sourceType: data.sourceType,
        sourceId: data.sourceId,
        quantityIn: data.quantityIn,
        // A new layer is untouched: everything that came in is still in it.
        // Written from the same two values rather than passed separately,
        // so a caller cannot create a layer that is already partly consumed.
        quantityRemaining: data.quantityIn,
        unitCost: data.unitCost,
        totalCost: data.totalCost,
        costRemaining: data.totalCost,
        serialNumber: data.serialNumber ?? null,
      },
    });
  }

  async lockProductLayers(productId: string): Promise<void> {
    // Raw SQL because Prisma has no `FOR UPDATE`. Ordered by primary key so
    // two transactions locking the same product take the rows in the same
    // sequence and cannot deadlock against each other.
    await this.db.$queryRaw`
      SELECT "id" FROM "inventory_layers"
       WHERE "product_id" = ${productId}::uuid
       ORDER BY "id"
         FOR UPDATE
    `;
  }

  async findOpenLayers(productId: string): Promise<InventoryLayer[]> {
    return this.db.inventoryLayer.findMany({
      where: { productId, quantityRemaining: { gt: 0 } },
      // Oldest first, as a total order — the costing functions re-sort by
      // the same three keys, so this is what they see and what a reader
      // debugging a consumption sees are the same sequence.
      orderBy: [{ acquiredAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async findAllLayers(productId: string): Promise<InventoryLayer[]> {
    return this.db.inventoryLayer.findMany({
      where: { productId },
      orderBy: [{ acquiredAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async findByIds(ids: string[]): Promise<InventoryLayer[]> {
    if (ids.length === 0) return [];
    return this.db.inventoryLayer.findMany({
      where: { id: { in: ids } },
    });
  }

  async consume(layerId: string, data: ConsumeLayerData): Promise<boolean> {
    // ONE statement: the condition and the decrement cannot be separated by
    // another transaction. `updateMany` rather than `update` because a
    // `where` that matches nothing must return a count, not throw — "somebody
    // else took these units" is an outcome this caller handles, not an
    // exception.
    const result = await this.db.inventoryLayer.updateMany({
      where: {
        id: layerId,
        quantityRemaining: { gte: data.quantity },
        costRemaining: { gte: data.cost },
      },
      data: {
        quantityRemaining: { decrement: data.quantity },
        costRemaining: { decrement: data.cost },
      },
    });
    return result.count === 1;
  }

  async valuationAsOf(asOf: Date, productId?: string): Promise<LayerValuationRow[]> {
    // Written as raw SQL rather than two Prisma aggregates because the
    // consumption side has to be dated by its MOVEMENT's date, which is two
    // joins away from the layer — and doing it in application code would
    // mean pulling every consumption row of every product into memory to
    // sum it.
    const rows = await this.db.$queryRaw<
      { product_id: string; quantity: Prisma.Decimal; value: Prisma.Decimal }[]
    >`
      WITH layers_in AS (
        SELECT l."product_id",
               SUM(l."quantity_in")  AS quantity_in,
               SUM(l."total_cost")   AS cost_in
          FROM "inventory_layers" l
         WHERE l."acquired_at" <= ${asOf}::date
           AND (${productId ?? null}::uuid IS NULL OR l."product_id" = ${productId ?? null}::uuid)
         GROUP BY l."product_id"
      ),
      consumed AS (
        SELECT l."product_id",
               SUM(c."quantity_consumed") AS quantity_out,
               SUM(c."total_cost")        AS cost_out
          FROM "layer_consumptions" c
          JOIN "inventory_layers" l    ON l."id" = c."inventory_layer_id"
          JOIN "inventory_movements" m ON m."id" = c."inventory_movement_id"
         WHERE m."movement_date" <= ${asOf}::date
           AND (${productId ?? null}::uuid IS NULL OR l."product_id" = ${productId ?? null}::uuid)
         GROUP BY l."product_id"
      )
      SELECT i."product_id",
             (i.quantity_in - COALESCE(c.quantity_out, 0))::numeric(20,6) AS quantity,
             (i.cost_in     - COALESCE(c.cost_out, 0))::numeric(18,2)     AS value
        FROM layers_in i
        LEFT JOIN consumed c ON c."product_id" = i."product_id"
       ORDER BY i."product_id"
    `;

    return rows.map((row) => ({
      productId: row.product_id,
      quantity: row.quantity,
      value: row.value,
    }));
  }
}

export const inventoryLayerRepository = new PrismaInventoryLayerRepository();

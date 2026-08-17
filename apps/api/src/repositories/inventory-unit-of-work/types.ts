import type { JournalWriteContext } from '../journal-unit-of-work/types.js';
import type { InventoryLayerRepository } from '../inventory-layer-repository/types.js';
import type { InventoryMovementRepository } from '../inventory-movement-repository/types.js';
import type { ProductRepository } from '../product-repository/types.js';
import type { StockCountRepository } from '../stock-count-repository/types.js';

/**
 * Everything an inventory write needs, all scoped to the SAME open database
 * transaction — extends `JournalWriteContext` (not a separate, parallel
 * shape) so the exact same `postWithinTransaction()` call the Journal
 * Posting Service already exposes works unmodified here too. Mirrors
 * `AssetWriteContext` exactly.
 */
export interface InventoryWriteContext extends JournalWriteContext {
  productRepository: ProductRepository;
  inventoryLayerRepository: InventoryLayerRepository;
  inventoryMovementRepository: InventoryMovementRepository;
  stockCountRepository: StockCountRepository;
}

/**
 * The unit of work for the composed atomic writes inventory needs.
 *
 * ── What must never come apart, and why each pair is here ──────────────
 *
 * A purchase writes a layer, a movement and an entry. A sale writes a
 * movement, one or two entries, N layer decrements and N consumption rows.
 * A completed count writes lines, an entry, layer decrements and
 * consumptions. Every one of those is a set whose partial application is
 * worse than its absence:
 *
 *   - an entry without its layer means the books say stock was bought and
 *     nothing can ever be sold from it;
 *   - a layer without its entry means stock exists that the Balance Sheet
 *     has never heard of;
 *   - decremented layers without their consumption rows mean a cost of
 *     goods sold figure that cannot be explained, which is TR-INV-01's
 *     whole subject;
 *   - consumption rows without the decrement mean the same units can be
 *     sold twice.
 *
 * SERIALIZABLE, and that is not decoration either: TR-INV-02 requires layer
 * selection to run under it, because the entire correctness of "these units
 * are still here" depends on nothing else having taken them between the
 * read and the write. `InventoryLayerRepository.lockProductLayers` is the
 * lock that makes the common case wait instead of abort.
 */
export interface InventoryUnitOfWork {
  runSerializable<T>(fn: (ctx: InventoryWriteContext) => Promise<T>): Promise<T>;
}

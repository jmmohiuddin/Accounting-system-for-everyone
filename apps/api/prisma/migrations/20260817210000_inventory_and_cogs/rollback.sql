-- Rollback for 20260817210000_inventory_and_cogs
--
-- ── A GUARD FIRST, because this one can strand financial records ───────
--
-- Every inventory movement that carries a journal entry has an IMMUTABLE
-- entry behind it (Trigger 5). Dropping these tables would leave those
-- entries in the books with nothing to explain them: Cost of Goods Sold
-- charged, Inventory reduced, and no record anywhere of WHICH GOODS, at
-- what cost, from which purchase. `layer_consumptions` is the only place
-- that decomposition has ever existed — that is the entire reason
-- TR-INV-01 requires the row — so once it is gone, no COGS figure in the
-- period can be explained or re-derived by anybody, ever.
--
-- The same is true of a completed stock count: its adjustment entry says
-- goods worth X went missing, and the count lines are the only record of
-- which goods and how many.
--
-- So this refuses rather than guessing, exactly as 20260817180000's and
-- 20260817200000's guards do. The remedy is not to relax it. It is that
-- real purchases, sales and counts have been recorded, and they must be
-- REVERSED through the application (which posts proper reversals, leaving
-- both sides on the record) before the register that produced them can go.
--
-- A product with no movements, a DRAFT count, and a layer that was never
-- consumed are a different matter entirely: they have recorded nothing in
-- the books, so dropping them destroys a catalogue and no history.

DO $$
DECLARE
  posted_movements BIGINT;
  completed_counts BIGINT;
BEGIN
  SELECT count(*) INTO posted_movements
    FROM "inventory_movements"
   WHERE "journal_entry_id" IS NOT NULL
      OR "revenue_journal_entry_id" IS NOT NULL;

  SELECT count(*) INTO completed_counts
    FROM "stock_counts"
   WHERE "journal_entry_id" IS NOT NULL;

  IF posted_movements > 0 OR completed_counts > 0 THEN
    RAISE EXCEPTION
      'Cannot roll back the inventory migration: % stock movement(s) and % stock count(s) each '
      'have an immutable journal entry behind them. Dropping them would leave those entries '
      'unexplained and would destroy the only record of which purchase each taka of cost of goods '
      'sold came from. Reverse the movements through the application first.',
      posted_movements, completed_counts
      USING ERRCODE = 'P0001';
  END IF;
END $$;

-- ── 1. The seven tables, child-first ──────────────────────────────────
--
-- Order matters: every DROP below is blocked by a foreign key from the one
-- above it, so this is the reverse of the order the forward migration
-- created them in. DROP TABLE takes each table's primary key, indexes,
-- foreign keys and CHECK constraints with it — none of the eight CHECKs
-- the forward migration added exists on any other table, so none needs its
-- own statement here.
--
-- `stock_count_lines` would cascade from `stock_counts` anyway; it is
-- dropped explicitly so this file reads as the inverse of the forward one
-- rather than relying on a cascade to be equivalent.

DROP TABLE IF EXISTS "layer_consumptions";
DROP TABLE IF EXISTS "stock_count_lines";
DROP TABLE IF EXISTS "stock_counts";
DROP TABLE IF EXISTS "inventory_movements";
DROP TABLE IF EXISTS "inventory_layers";
DROP TABLE IF EXISTS "products";
DROP TABLE IF EXISTS "product_categories";

-- ── 2. The five enums ─────────────────────────────────────────────────
--
-- Safe only because the tables above are gone: PostgreSQL refuses to drop
-- a type any column still uses, so if a DROP TABLE above were removed by
-- mistake this would fail loudly rather than corrupting anything.

DROP TYPE IF EXISTS "StockCountStatus";
DROP TYPE IF EXISTS "InventoryMovementType";
DROP TYPE IF EXISTS "ProductType";
DROP TYPE IF EXISTS "CostingMethod";
DROP TYPE IF EXISTS "InventorySystem";

-- ── 3. The five accounts ──────────────────────────────────────────────
--
-- Removed only when nothing has ever been recorded in them. An account
-- with journal lines against it is part of the permanent record and stays,
-- exactly as its lines do — deleting it would orphan immutable rows and
-- break the no-orphan-references check the verification engine runs.
--
-- The `NOT EXISTS` is therefore not defensive politeness. It is the
-- difference between a rollback and a corruption: the guard at the top of
-- this file already refuses when INVENTORY MOVEMENTS carry entries, but
-- these five accounts can also be touched by a hand-written entry that no
-- movement knows about, and that entry is just as immutable.

DELETE FROM "accounts" a
 WHERE a."system_role" IN ('INVENTORY', 'COST_OF_GOODS_SOLD', 'PURCHASES',
                           'FREIGHT_IN', 'INVENTORY_SHRINKAGE')
   AND a."code" IN ('1350', '5000', '5400', '5500', '5600')
   AND NOT EXISTS (SELECT 1 FROM "journal_lines" jl WHERE jl."account_id" = a."id");

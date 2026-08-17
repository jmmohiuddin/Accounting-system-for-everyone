-- M10 Products & Inventory (FR-90…FR-99) and M11 Cost of Goods Sold
-- (FR-100…FR-103). TRD §4.9, §5.4.
--
-- ══════════════════════════════════════════════════════════════════════
-- WHAT THIS IS: seven new tables and five new enums. Nothing existing
-- changes shape.
-- ══════════════════════════════════════════════════════════════════════
--
-- No table here has a live row to migrate, no column is added to an
-- existing table, and no enum is replaced — which is why this migration
-- has no backfill guards and the depreciation migration beside it is full
-- of them. The one thing it DOES touch that already exists is the chart of
-- accounts, and that is section 1.
--
-- ══════════════════════════════════════════════════════════════════════
-- 1. The five accounts that never existed
-- ══════════════════════════════════════════════════════════════════════
--
-- `AccountRole` has carried INVENTORY, COST_OF_GOODS_SOLD, PURCHASES,
-- FREIGHT_IN and INVENTORY_SHRINKAGE since the semantic-roles migration and
-- NO ACCOUNT HAS EVER HELD ANY OF THEM. `account-resolver.service.ts` listed
-- all five in DELIBERATELY_UNBOUND_ROLES with the reason "Phase 2 (M10/M11).
-- No caller." — and that list's own doc comment makes a forward promise:
-- the day an engine resolves one of these, the role moves up into
-- REQUIRED_ACCOUNT_ROLES in that commit. This is that commit for all five,
-- so this is where the accounts appear.
--
-- All five are resolved at a structural moment rather than opportunistically,
-- which is why they become REQUIRED rather than staying lazily bound:
--
--   INVENTORY and COST_OF_GOODS_SOLD are PINNED ONTO THE PRODUCT ROW at
--   creation (`products.inventory_account_id`, `products.expense_account_id`),
--   exactly as an Asset pins its three at acquisition. A chart missing
--   either must fail at boot, not on the first sale of the day.
--
--   PURCHASES and FREIGHT_IN are where every purchase lands in periodic
--   mode. A business set to periodic cannot record a single purchase
--   without them.
--
--   INVENTORY_SHRINKAGE is where a stock count's shortage lands (AC-143).
--
-- PURCHASE_RETURNS (5900) and PURCHASE_DISCOUNTS (5910) already exist,
-- seeded by FR-87's vendor credit note, and deliberately do NOT move into
-- REQUIRED: the periodic COGS worksheet reads them only when they carry a
-- balance, which is the same lazily-bound shape the credit note has.
--
-- 1350 Inventory sits between 1300 Prepaid Expenses and 1400 Accrued
-- Revenue. It is CURRENT (stock is expected to convert to cash inside
-- twelve months, AC-150) and its cash-flow class is OPERATING, because a
-- movement in stock is a working-capital movement on the indirect Cash
-- Flow Statement — never INVESTING, which is where equipment goes.
--
-- Idempotent on both code and role: `prisma migrate deploy` runs this once,
-- but seed.ts also declares all five for a database built fresh, and the
-- two must not collide.

INSERT INTO "accounts" ("id", "code", "name", "type", "system_role",
                        "liquidity_class", "cash_flow_class",
                        "is_contra", "is_system", "created_at")
SELECT gen_random_uuid(), '1350', 'Inventory', 'ASSET', 'INVENTORY',
       'CURRENT', 'OPERATING', false, true, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "accounts" WHERE "code" = '1350')
  AND NOT EXISTS (SELECT 1 FROM "accounts" WHERE "system_role" = 'INVENTORY');

INSERT INTO "accounts" ("id", "code", "name", "type", "system_role",
                        "income_statement_class", "cash_flow_class",
                        "is_contra", "is_system", "created_at")
SELECT gen_random_uuid(), '5000', 'Cost of Goods Sold', 'EXPENSE', 'COST_OF_GOODS_SOLD',
       'OPERATING', 'OPERATING', false, true, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "accounts" WHERE "code" = '5000')
  AND NOT EXISTS (SELECT 1 FROM "accounts" WHERE "system_role" = 'COST_OF_GOODS_SOLD');

-- Purchases and Freight-In are TEMPORARY accounts in the periodic system:
-- they accumulate all period and are cleared to zero by the period-end
-- COGS entry (Document 1 §3.5). They are EXPENSE-typed so the close's
-- existing temporary-account sweep already knows what to do with anything
-- left in them, and so INV-15 catches a period-end entry that forgot to
-- clear one — which is the single easiest way to double-count the same
-- cost, stated as such in Document 1 §3.5.
INSERT INTO "accounts" ("id", "code", "name", "type", "system_role",
                        "income_statement_class", "cash_flow_class",
                        "is_contra", "is_system", "created_at")
SELECT gen_random_uuid(), '5400', 'Purchases', 'EXPENSE', 'PURCHASES',
       'OPERATING', 'OPERATING', false, true, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "accounts" WHERE "code" = '5400')
  AND NOT EXISTS (SELECT 1 FROM "accounts" WHERE "system_role" = 'PURCHASES');

INSERT INTO "accounts" ("id", "code", "name", "type", "system_role",
                        "income_statement_class", "cash_flow_class",
                        "is_contra", "is_system", "created_at")
SELECT gen_random_uuid(), '5500', 'Freight-In', 'EXPENSE', 'FREIGHT_IN',
       'OPERATING', 'OPERATING', false, true, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "accounts" WHERE "code" = '5500')
  AND NOT EXISTS (SELECT 1 FROM "accounts" WHERE "system_role" = 'FREIGHT_IN');

-- Not a contra account, and worth saying why: shrinkage is a REAL COST the
-- business incurred (goods it paid for and no longer has), not a reduction
-- of another figure. Netting it against Cost of Goods Sold would hide the
-- one number a shopkeeper most needs to see on its own.
INSERT INTO "accounts" ("id", "code", "name", "type", "system_role",
                        "income_statement_class", "cash_flow_class",
                        "is_contra", "is_system", "created_at")
SELECT gen_random_uuid(), '5600', 'Inventory Shrinkage', 'EXPENSE', 'INVENTORY_SHRINKAGE',
       'OPERATING', 'OPERATING', false, true, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "accounts" WHERE "code" = '5600')
  AND NOT EXISTS (SELECT 1 FROM "accounts" WHERE "system_role" = 'INVENTORY_SHRINKAGE');

-- ══════════════════════════════════════════════════════════════════════
-- 2. The five new enums
-- ══════════════════════════════════════════════════════════════════════
--
-- `InventoryMovementType` deliberately omits three of TRD §4.9's eight
-- values — TRANSFER, RETURN_IN and ADJUSTMENT — each because nothing in
-- this build could write it, which is the same defect as an account role
-- with no caller and exactly what section 1 above exists to clear up. The
-- enum's own comment in schema.prisma names what each is waiting for.

CREATE TYPE "InventorySystem" AS ENUM ('PERPETUAL', 'PERIODIC');

CREATE TYPE "CostingMethod" AS ENUM ('FIFO', 'LIFO', 'WEIGHTED_AVERAGE', 'SPECIFIC');

CREATE TYPE "ProductType" AS ENUM ('STOCK', 'NON_STOCK', 'SERVICE');

CREATE TYPE "InventoryMovementType" AS ENUM
  ('PURCHASE', 'SALE', 'RETURN_OUT', 'COUNT', 'OPENING');

CREATE TYPE "StockCountStatus" AS ENUM ('DRAFT', 'COUNTING', 'COMPLETED');

-- ══════════════════════════════════════════════════════════════════════
-- 3. The seven tables
-- ══════════════════════════════════════════════════════════════════════

-- CreateTable
CREATE TABLE "product_categories" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "product_type" "ProductType" NOT NULL DEFAULT 'STOCK',
    "unit_of_measure" TEXT NOT NULL DEFAULT 'piece',
    "sale_price" DECIMAL(18,2),
    "purchase_price" DECIMAL(18,2),
    "category_id" UUID,
    "income_account_id" UUID NOT NULL,
    "expense_account_id" UUID NOT NULL,
    "inventory_account_id" UUID,
    "costing_method" "CostingMethod",
    "reorder_level" DECIMAL(20,6),
    "is_serialized" BOOLEAN NOT NULL DEFAULT false,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_founder_id" UUID NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_layers" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "acquired_at" DATE NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_id" UUID NOT NULL,
    "quantity_in" DECIMAL(20,6) NOT NULL,
    "quantity_remaining" DECIMAL(20,6) NOT NULL,
    "unit_cost" DECIMAL(20,6) NOT NULL,
    "total_cost" DECIMAL(18,2) NOT NULL,
    "cost_remaining" DECIMAL(18,2) NOT NULL,
    "serial_number" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_layers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_movements" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "movement_date" DATE NOT NULL,
    "movement_type" "InventoryMovementType" NOT NULL,
    "quantity" DECIMAL(20,6) NOT NULL,
    "unit_cost" DECIMAL(20,6),
    "total_cost" DECIMAL(18,2),
    "costing_method" "CostingMethod",
    "inventory_system" "InventorySystem" NOT NULL,
    "journal_entry_id" UUID,
    "revenue_journal_entry_id" UUID,
    "source_type" TEXT NOT NULL,
    "source_id" UUID NOT NULL,
    "note" TEXT,
    "created_by_founder_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "layer_consumptions" (
    "id" UUID NOT NULL,
    "inventory_movement_id" UUID NOT NULL,
    "inventory_layer_id" UUID NOT NULL,
    "quantity_consumed" DECIMAL(20,6) NOT NULL,
    "unit_cost" DECIMAL(20,6) NOT NULL,
    "total_cost" DECIMAL(18,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "layer_consumptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_counts" (
    "id" UUID NOT NULL,
    "count_date" DATE NOT NULL,
    "status" "StockCountStatus" NOT NULL DEFAULT 'DRAFT',
    "inventory_system" "InventorySystem" NOT NULL,
    "journal_entry_id" UUID,
    "notes" TEXT,
    "completed_at" TIMESTAMPTZ(3),
    "created_by_founder_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_counts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_count_lines" (
    "id" UUID NOT NULL,
    "stock_count_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "expected_quantity" DECIMAL(20,6) NOT NULL,
    "expected_value" DECIMAL(18,2) NOT NULL,
    "counted_quantity" DECIMAL(20,6) NOT NULL,
    "counted_value" DECIMAL(18,2) NOT NULL,
    "variance" DECIMAL(20,6) NOT NULL,
    "variance_value" DECIMAL(18,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_count_lines_pkey" PRIMARY KEY ("id")
);

-- ══════════════════════════════════════════════════════════════════════
-- 4. The CHECK constraints — TR-INV-03, and the money beside it
-- ══════════════════════════════════════════════════════════════════════
--
-- TR-INV-03 asks for exactly the first of these, and says why in terms
-- worth repeating: layer state is a MAINTAINED column rather than a
-- derivation, and "the check constraint makes drift impossible rather than
-- merely detectable".
--
-- The second is the same guarantee for the MONEY in the layer, and it is
-- not in the TRD because the TRD's layer has no `cost_remaining` column.
-- This one does, for the reason written out on the model: the rounding
-- residual of a partly-consumed layer has to live somewhere, and a
-- quantity that says 3 units remain while the money says 0.00 remains is
-- exactly the drift the first constraint exists to prevent, in the column
-- that ends up on the Balance Sheet.
--
-- The third is not about drift at all. `quantity_in` and `total_cost` are
-- what the layer WAS, and neither is ever written twice; a zero or negative
-- one is a purchase of nothing, which is not a layer.
--
-- Written by hand here rather than expressed in Prisma, which cannot
-- declare a CHECK — the same reason the line-shape constraints and the
-- partial unique indexes on `accounts` are hand-written.

ALTER TABLE "inventory_layers"
  ADD CONSTRAINT "inventory_layers_quantity_remaining_check"
  CHECK ("quantity_remaining" >= 0 AND "quantity_remaining" <= "quantity_in");

ALTER TABLE "inventory_layers"
  ADD CONSTRAINT "inventory_layers_cost_remaining_check"
  CHECK ("cost_remaining" >= 0 AND "cost_remaining" <= "total_cost");

ALTER TABLE "inventory_layers"
  ADD CONSTRAINT "inventory_layers_positive_check"
  CHECK ("quantity_in" > 0 AND "total_cost" >= 0 AND "unit_cost" >= 0);

-- A consumption takes a positive quantity for a non-negative amount. Zero
-- of either is a row that explains nothing, and a negative one is a
-- consumption that PUT STOCK BACK, which is a RETURN_IN movement with its
-- own layer, not a negative row here.
ALTER TABLE "layer_consumptions"
  ADD CONSTRAINT "layer_consumptions_positive_check"
  CHECK ("quantity_consumed" > 0 AND "total_cost" >= 0 AND "unit_cost" >= 0);

-- The count's own arithmetic, enforced where it cannot be argued with.
-- FR-96 defines variance as counted less expected; a row where the three
-- figures disagree is a variance nobody can explain, and it would flow
-- straight into a shrinkage entry.
ALTER TABLE "stock_count_lines"
  ADD CONSTRAINT "stock_count_lines_variance_check"
  CHECK ("variance" = "counted_quantity" - "expected_quantity"
     AND "variance_value" = "counted_value" - "expected_value");

ALTER TABLE "stock_count_lines"
  ADD CONSTRAINT "stock_count_lines_non_negative_check"
  CHECK ("counted_quantity" >= 0 AND "expected_quantity" >= 0);

-- ══════════════════════════════════════════════════════════════════════
-- 5. Indexes and foreign keys
-- ══════════════════════════════════════════════════════════════════════

-- CreateIndex
CREATE UNIQUE INDEX "product_categories_name_key" ON "product_categories"("name");

-- CreateIndex
CREATE UNIQUE INDEX "products_sku_key" ON "products"("sku");

-- CreateIndex
CREATE INDEX "products_category_id_idx" ON "products"("category_id");

-- CreateIndex
CREATE INDEX "products_product_type_idx" ON "products"("product_type");

-- CreateIndex
CREATE INDEX "inventory_layers_product_id_acquired_at_idx" ON "inventory_layers"("product_id", "acquired_at");

-- CreateIndex
CREATE INDEX "inventory_layers_product_id_serial_number_idx" ON "inventory_layers"("product_id", "serial_number");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_movements_journal_entry_id_key" ON "inventory_movements"("journal_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_movements_revenue_journal_entry_id_key" ON "inventory_movements"("revenue_journal_entry_id");

-- CreateIndex
CREATE INDEX "inventory_movements_product_id_movement_date_idx" ON "inventory_movements"("product_id", "movement_date");

-- CreateIndex
CREATE INDEX "inventory_movements_movement_type_movement_date_idx" ON "inventory_movements"("movement_type", "movement_date");

-- CreateIndex
CREATE INDEX "layer_consumptions_inventory_movement_id_idx" ON "layer_consumptions"("inventory_movement_id");

-- CreateIndex
CREATE INDEX "layer_consumptions_inventory_layer_id_idx" ON "layer_consumptions"("inventory_layer_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_counts_journal_entry_id_key" ON "stock_counts"("journal_entry_id");

-- CreateIndex
CREATE INDEX "stock_counts_count_date_idx" ON "stock_counts"("count_date");

-- CreateIndex
CREATE INDEX "stock_count_lines_product_id_idx" ON "stock_count_lines"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_count_lines_stock_count_id_product_id_key" ON "stock_count_lines"("stock_count_id", "product_id");

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_income_account_id_fkey" FOREIGN KEY ("income_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_expense_account_id_fkey" FOREIGN KEY ("expense_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_inventory_account_id_fkey" FOREIGN KEY ("inventory_account_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_created_by_founder_id_fkey" FOREIGN KEY ("created_by_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_layers" ADD CONSTRAINT "inventory_layers_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_revenue_journal_entry_id_fkey" FOREIGN KEY ("revenue_journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_created_by_founder_id_fkey" FOREIGN KEY ("created_by_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "layer_consumptions" ADD CONSTRAINT "layer_consumptions_inventory_movement_id_fkey" FOREIGN KEY ("inventory_movement_id") REFERENCES "inventory_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "layer_consumptions" ADD CONSTRAINT "layer_consumptions_inventory_layer_id_fkey" FOREIGN KEY ("inventory_layer_id") REFERENCES "inventory_layers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_created_by_founder_id_fkey" FOREIGN KEY ("created_by_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_count_lines" ADD CONSTRAINT "stock_count_lines_stock_count_id_fkey" FOREIGN KEY ("stock_count_id") REFERENCES "stock_counts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_count_lines" ADD CONSTRAINT "stock_count_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

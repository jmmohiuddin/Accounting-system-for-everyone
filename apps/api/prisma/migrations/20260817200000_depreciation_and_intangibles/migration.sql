-- M12 depreciation (FR-112…FR-116) and M13 intangibles (FR-120…FR-123)
--
-- ══════════════════════════════════════════════════════════════════════
-- WHAT THIS IS NOT: an additive column set
-- ══════════════════════════════════════════════════════════════════════
--
-- `assets` is a table with LIVE ROWS whose acquisition entries are already
-- in an immutable ledger. This migration adds eleven NOT NULL columns to
-- it, replaces its category enum with a foreign key to a new table, and
-- replaces `AssetStatus` outright. Every one of those needs an answer to
-- "and what happens to the rows that are already there", and the answers
-- are written out below rather than left to whatever the default is.
--
-- Every NOT NULL column is therefore added in three steps — ADD nullable,
-- BACKFILL, SET NOT NULL — with a guard that RAISES if the backfill left
-- anything null. A migration that quietly writes a wrong default into a
-- financial column is worse than one that refuses to run.
--
-- ══════════════════════════════════════════════════════════════════════
-- 1. The four accounts that never existed
-- ══════════════════════════════════════════════════════════════════════
--
-- `AccountRole` has carried ACCUMULATED_DEPRECIATION, INTANGIBLE_ASSET,
-- ACCUMULATED_AMORTIZATION and AMORTIZATION_EXPENSE since the
-- semantic-roles migration and NO ACCOUNT HAS EVER HELD ANY OF THEM —
-- exactly the situation PURCHASE_RETURNS was in before FR-87 found it by
-- throwing. This is the commit that gives all four a caller, so this is
-- the commit that binds them (R-11, and the completeness test in
-- account-resolver enforces the pairing).
--
-- DEPRECIATION_EXPENSE is the fifth role moving into REQUIRED, and it is
-- the only one that needs no INSERT here: `6700 Depreciation` has been
-- seeded and bound since the beginning. It has simply never had anything
-- post to it.
--
-- Accumulated Depreciation and Accumulated Amortization are ASSET-typed
-- CONTRA accounts (credit-normal), netted against 1500 and 1600 on the
-- Balance Sheet — `Account.isContra`'s own doc comment names Accumulated
-- Depreciation as the archetype, so this is the case it was built for.
--
-- Idempotent on both code and role: `prisma migrate deploy` runs this once,
-- but seed.ts also declares all four for a database built fresh, and the
-- two must not collide.

INSERT INTO "accounts" ("id", "code", "name", "type", "system_role",
                        "liquidity_class", "cash_flow_class",
                        "is_contra", "is_system", "created_at")
SELECT gen_random_uuid(), '1550', 'Accumulated Depreciation', 'ASSET', 'ACCUMULATED_DEPRECIATION',
       'NON_CURRENT', 'INVESTING', true, true, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "accounts" WHERE "code" = '1550')
  AND NOT EXISTS (SELECT 1 FROM "accounts" WHERE "system_role" = 'ACCUMULATED_DEPRECIATION');

INSERT INTO "accounts" ("id", "code", "name", "type", "system_role",
                        "liquidity_class", "cash_flow_class",
                        "is_contra", "is_system", "created_at")
SELECT gen_random_uuid(), '1600', 'Intangible Assets', 'ASSET', 'INTANGIBLE_ASSET',
       'NON_CURRENT', 'INVESTING', false, true, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "accounts" WHERE "code" = '1600')
  AND NOT EXISTS (SELECT 1 FROM "accounts" WHERE "system_role" = 'INTANGIBLE_ASSET');

INSERT INTO "accounts" ("id", "code", "name", "type", "system_role",
                        "liquidity_class", "cash_flow_class",
                        "is_contra", "is_system", "created_at")
SELECT gen_random_uuid(), '1650', 'Accumulated Amortization', 'ASSET', 'ACCUMULATED_AMORTIZATION',
       'NON_CURRENT', 'INVESTING', true, true, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "accounts" WHERE "code" = '1650')
  AND NOT EXISTS (SELECT 1 FROM "accounts" WHERE "system_role" = 'ACCUMULATED_AMORTIZATION');

INSERT INTO "accounts" ("id", "code", "name", "type", "system_role",
                        "income_statement_class",
                        "is_contra", "is_system", "created_at")
SELECT gen_random_uuid(), '6750', 'Amortization', 'EXPENSE', 'AMORTIZATION_EXPENSE',
       'OPERATING', false, true, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "accounts" WHERE "code" = '6750')
  AND NOT EXISTS (SELECT 1 FROM "accounts" WHERE "system_role" = 'AMORTIZATION_EXPENSE');

-- The contra pairings, set as a second statement so they work whether the
-- rows above were just inserted or already existed.
UPDATE "accounts" contra
   SET "contra_of_account_id" = parent."id"
  FROM "accounts" parent
 WHERE contra."system_role" = 'ACCUMULATED_DEPRECIATION'
   AND parent."system_role" = 'FIXED_ASSET'
   AND contra."contra_of_account_id" IS NULL;

UPDATE "accounts" contra
   SET "contra_of_account_id" = parent."id"
  FROM "accounts" parent
 WHERE contra."system_role" = 'ACCUMULATED_AMORTIZATION'
   AND parent."system_role" = 'INTANGIBLE_ASSET'
   AND contra."contra_of_account_id" IS NULL;

-- ══════════════════════════════════════════════════════════════════════
-- 2. The new enums
-- ══════════════════════════════════════════════════════════════════════

CREATE TYPE "AssetClass" AS ENUM ('TANGIBLE', 'INTANGIBLE');

-- §5.5 gives exactly three methods. NONE is the fourth value and it is not
-- "unset" — it is the deliberate statement that this asset does not
-- depreciate, which land genuinely does not, and which every asset
-- acquired before this module existed must be (see §5 below).
CREATE TYPE "DepreciationMethod" AS ENUM
  ('STRAIGHT_LINE', 'DOUBLE_DECLINING', 'UNITS_OF_PRODUCTION', 'NONE');

-- TR-DEP-02 / FR-121: which of an intangible's two lives governed.
CREATE TYPE "GoverningLife" AS ENUM ('USEFUL', 'LEGAL', 'EQUAL');

-- ══════════════════════════════════════════════════════════════════════
-- 3. asset_categories — the enum becomes a table
-- ══════════════════════════════════════════════════════════════════════
--
-- FR-112 requires "default useful lives per category, editable", and an
-- editable default cannot live in a Prisma enum. The five enum members
-- become five rows carrying the same five names, so nothing a user has
-- already classified changes meaning.
--
-- The default lives are ordinary commercial ones and are DEFAULTS: they
-- are copied onto an Asset at acquisition and never read again, so editing
-- a category tomorrow cannot restate an existing asset's schedule.

CREATE TABLE "asset_categories" (
  "id"                          UUID NOT NULL,
  "name"                        TEXT NOT NULL,
  "asset_class"                 "AssetClass" NOT NULL DEFAULT 'TANGIBLE',
  "default_useful_life_months"  INTEGER NOT NULL,
  "default_depreciation_method" "DepreciationMethod" NOT NULL DEFAULT 'STRAIGHT_LINE',
  "archived_at"                 TIMESTAMPTZ(3),
  "created_at"                  TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "asset_categories_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "asset_categories_name_key" ON "asset_categories" ("name");

-- A life of zero months would make `(cost - salvage) / usefulLifeMonths` a
-- division by zero, and a negative one is not a life at all.
ALTER TABLE "asset_categories"
  ADD CONSTRAINT "asset_categories_default_useful_life_positive"
    CHECK ("default_useful_life_months" > 0);

INSERT INTO "asset_categories"
  ("id", "name", "asset_class", "default_useful_life_months", "default_depreciation_method", "created_at")
VALUES
  (gen_random_uuid(), 'EQUIPMENT',   'TANGIBLE',   60,  'STRAIGHT_LINE', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'FURNITURE',   'TANGIBLE',   120, 'STRAIGHT_LINE', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'ELECTRONICS', 'TANGIBLE',   36,  'STRAIGHT_LINE', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'VEHICLE',     'TANGIBLE',   60,  'STRAIGHT_LINE', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'OTHER',       'TANGIBLE',   60,  'STRAIGHT_LINE', CURRENT_TIMESTAMP),
  -- M13 (FR-120): the five intangible kinds the requirement names. They
  -- exist from the start rather than being created on first use, because an
  -- intangible register whose categories a user must invent is a register
  -- that will be classified inconsistently from day one.
  (gen_random_uuid(), 'PATENT',      'INTANGIBLE', 240, 'STRAIGHT_LINE', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'COPYRIGHT',   'INTANGIBLE', 240, 'STRAIGHT_LINE', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'TRADEMARK',   'INTANGIBLE', 120, 'STRAIGHT_LINE', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'LICENCE',     'INTANGIBLE', 60,  'STRAIGHT_LINE', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'SOFTWARE',    'INTANGIBLE', 36,  'STRAIGHT_LINE', CURRENT_TIMESTAMP);

-- ══════════════════════════════════════════════════════════════════════
-- 4. assets — the new columns, added nullable
-- ══════════════════════════════════════════════════════════════════════

ALTER TABLE "assets"
  ADD COLUMN "asset_number"           TEXT,
  ADD COLUMN "description"            TEXT,
  ADD COLUMN "asset_class"            "AssetClass" NOT NULL DEFAULT 'TANGIBLE',
  ADD COLUMN "category_id"            UUID,
  ADD COLUMN "in_use"                 BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "in_service_date"        DATE,
  ADD COLUMN "salvage_value"          DECIMAL(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN "useful_life_months"     INTEGER,
  ADD COLUMN "legal_life_months"      INTEGER,
  ADD COLUMN "depreciation_method"    "DepreciationMethod" NOT NULL DEFAULT 'STRAIGHT_LINE',
  ADD COLUMN "total_expected_units"   DECIMAL(18,4),
  ADD COLUMN "asset_account_id"       UUID,
  ADD COLUMN "accumulated_account_id" UUID,
  ADD COLUMN "expense_account_id"     UUID,
  ADD COLUMN "disposal_date"          DATE;

-- ══════════════════════════════════════════════════════════════════════
-- 5. assets — the backfill, decision by decision
-- ══════════════════════════════════════════════════════════════════════

-- ── asset_number ──────────────────────────────────────────────────────
-- FA-0001 upward, ordered by purchase date then creation, so the numbers
-- run in the order the assets were actually acquired rather than in
-- whatever order the table happens to return. Every existing asset is
-- TANGIBLE (there was no way to record an intangible before this
-- migration), so every existing number takes the FA prefix.
UPDATE "assets" a
   SET "asset_number" = 'FA-' || lpad(seq."rn"::text, 4, '0')
  FROM (
    SELECT "id", row_number() OVER (ORDER BY "purchase_date", "created_at", "id") AS "rn"
      FROM "assets"
  ) seq
 WHERE a."id" = seq."id";

-- ── category_id ───────────────────────────────────────────────────────
-- Straight across from the old enum: the five category rows carry the same
-- five names, so this is a rename of the storage, not a reclassification.
UPDATE "assets" a
   SET "category_id" = c."id"
  FROM "asset_categories" c
 WHERE c."name" = a."category"::text;

-- ── in_use ────────────────────────────────────────────────────────────
-- The old status conflated an OPERATIONAL fact (is anyone using it) with
-- an ACCOUNTING one (where is it in its life). The accounting half becomes
-- the new `status`; the operational half is preserved HERE rather than
-- discarded, because an idle asset still depreciates and "IDLE" was a real
-- thing a user typed.
UPDATE "assets" SET "in_use" = ("status"::text <> 'IDLE');

-- ── in_service_date ───────────────────────────────────────────────────
-- The purchase date is the only date these rows have. It is also the right
-- answer for the overwhelming majority of them — an asset bought and used
-- is in service the day it arrives — and where it is wrong the asset is
-- being backfilled to method NONE anyway (below), so nothing depends on it.
UPDATE "assets" SET "in_service_date" = "purchase_date";

-- ── useful_life_months ────────────────────────────────────────────────
-- From the category's default. Not read by anything while the method is
-- NONE; populated so the column can be NOT NULL and so a user who later
-- switches an existing asset to a real method starts from a sane figure
-- rather than from a blank.
UPDATE "assets" a
   SET "useful_life_months" = c."default_useful_life_months"
  FROM "asset_categories" c
 WHERE c."id" = a."category_id";

-- ── depreciation_method: NONE, and this is the important one ──────────
--
-- Every existing asset was acquired under a regime in which depreciation
-- did not exist. Backfilling STRAIGHT_LINE would generate a schedule
-- stretching back to each asset's purchase date, and the very first run of
-- `npm run depreciation:post` would post every one of those catch-up
-- periods at once — silently restating months that may already be CLOSED,
-- against assets whose salvage value nobody has ever been asked for.
--
-- So they are NONE. An existing asset does not start depreciating because
-- a migration ran; it starts depreciating when a human opens it, states a
-- salvage value and a useful life, and asks for a schedule. That is a
-- decision with an owner, which is what it should be.
--
-- Written as an explicit UPDATE rather than left to the column DEFAULT,
-- because the default is STRAIGHT_LINE — which is right for a NEW asset
-- and wrong for these, and the difference is the entire point.
UPDATE "assets" SET "depreciation_method" = 'NONE';

-- ── the three account ids ─────────────────────────────────────────────
-- Every existing asset is tangible, so all three come from the tangible
-- roles. FIXED_ASSET is where their acquisition entries already posted, so
-- this is not a choice — it is a record of what the ledger already says.
UPDATE "assets" a
   SET "asset_account_id"       = (SELECT "id" FROM "accounts" WHERE "system_role" = 'FIXED_ASSET'),
       "accumulated_account_id" = (SELECT "id" FROM "accounts" WHERE "system_role" = 'ACCUMULATED_DEPRECIATION'),
       "expense_account_id"     = (SELECT "id" FROM "accounts" WHERE "system_role" = 'DEPRECIATION_EXPENSE');

-- ── disposal_date ─────────────────────────────────────────────────────
-- TRD §4.10 names a `disposalDate` alongside the existing `disposedAt`.
-- They are not duplicates: `disposed_at` is the server timestamp of the
-- action, `disposal_date` is the business-effective date the entry was
-- posted on, which may be backdated. For rows already on disk the two were
-- necessarily the same moment, so the effective date is that timestamp's
-- calendar day.
UPDATE "assets" SET "disposal_date" = "disposed_at"::date WHERE "disposed_at" IS NOT NULL;

-- ── THE GUARD ─────────────────────────────────────────────────────────
-- Refuses rather than guessing. Reaching here with a null means a chart
-- without one of the four roles, or an asset carrying a category name that
-- is not in the table — both of which are real conditions this migration
-- must not paper over by writing a plausible wrong value.
DO $$
DECLARE bad BIGINT;
BEGIN
  SELECT count(*) INTO bad
    FROM "assets"
   WHERE "asset_number" IS NULL
      OR "category_id" IS NULL
      OR "in_service_date" IS NULL
      OR "useful_life_months" IS NULL
      OR "asset_account_id" IS NULL
      OR "accumulated_account_id" IS NULL
      OR "expense_account_id" IS NULL;

  IF bad > 0 THEN
    RAISE EXCEPTION
      'Cannot complete the depreciation migration: % asset row(s) could not be backfilled. '
      'This means the chart of accounts is missing FIXED_ASSET, ACCUMULATED_DEPRECIATION or '
      'DEPRECIATION_EXPENSE, or an asset carries a category with no matching asset_categories '
      'row. Fix the chart and re-run; do not relax this guard.',
      bad
      USING ERRCODE = 'P0001';
  END IF;
END $$;

-- ══════════════════════════════════════════════════════════════════════
-- 6. assets — lock the backfilled columns down
-- ══════════════════════════════════════════════════════════════════════

ALTER TABLE "assets"
  ALTER COLUMN "asset_number"           SET NOT NULL,
  ALTER COLUMN "category_id"            SET NOT NULL,
  ALTER COLUMN "in_service_date"        SET NOT NULL,
  ALTER COLUMN "useful_life_months"     SET NOT NULL,
  ALTER COLUMN "asset_account_id"       SET NOT NULL,
  ALTER COLUMN "accumulated_account_id" SET NOT NULL,
  ALTER COLUMN "expense_account_id"     SET NOT NULL;

CREATE UNIQUE INDEX "assets_asset_number_key" ON "assets" ("asset_number");
CREATE INDEX "assets_category_id_idx" ON "assets" ("category_id");
CREATE INDEX "assets_status_idx" ON "assets" ("status");

ALTER TABLE "assets"
  ADD CONSTRAINT "assets_category_id_fkey"
    FOREIGN KEY ("category_id") REFERENCES "asset_categories" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "assets_asset_account_id_fkey"
    FOREIGN KEY ("asset_account_id") REFERENCES "accounts" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "assets_accumulated_account_id_fkey"
    FOREIGN KEY ("accumulated_account_id") REFERENCES "accounts" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "assets_expense_account_id_fkey"
    FOREIGN KEY ("expense_account_id") REFERENCES "accounts" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- TR-DEP-01's precondition, at the storage layer. Salvage above cost makes
-- depreciable cost negative and every schedule built from it nonsense.
ALTER TABLE "assets"
  ADD CONSTRAINT "assets_salvage_not_above_cost" CHECK ("salvage_value" >= 0 AND "salvage_value" <= "cost"),
  ADD CONSTRAINT "assets_useful_life_positive"   CHECK ("useful_life_months" > 0),
  ADD CONSTRAINT "assets_legal_life_positive"    CHECK ("legal_life_months" IS NULL OR "legal_life_months" > 0),
  -- UNITS_OF_PRODUCTION divides by this figure. A method that needs it and
  -- has not got it is not a configuration the database should hold.
  ADD CONSTRAINT "assets_units_method_has_units" CHECK (
    "depreciation_method" <> 'UNITS_OF_PRODUCTION'
    OR ("total_expected_units" IS NOT NULL AND "total_expected_units" > 0)
  ),
  -- FR-120: a legal life is a fact about an intangible. A tangible asset
  -- has no legal life, and one recorded against it would be read by
  -- TR-DEP-02's min() and silently shorten the schedule.
  ADD CONSTRAINT "assets_legal_life_intangible_only" CHECK (
    "legal_life_months" IS NULL OR "asset_class" = 'INTANGIBLE'
  );

-- ══════════════════════════════════════════════════════════════════════
-- 7. assets — the old category column and its enum go
-- ══════════════════════════════════════════════════════════════════════

ALTER TABLE "assets" DROP COLUMN "category";
DROP TYPE "AssetCategory";

-- ══════════════════════════════════════════════════════════════════════
-- 8. AssetStatus: IN_USE|IDLE|SOLD|DISPOSED  ->  ACTIVE|FULLY_DEPRECIATED|DISPOSED
-- ══════════════════════════════════════════════════════════════════════
--
-- The mapping, and what each half of it costs:
--
--   IN_USE  -> ACTIVE   exact.
--   IDLE    -> ACTIVE   exact AS AN ACCOUNTING STATEMENT. The operational
--                       fact it also carried is not lost — §5 wrote it to
--                       `in_use` before this ran.
--   SOLD    -> DISPOSED lossless: a disposal with proceeds is a sale, and
--                       `disposal_proceeds > 0` says so. The distinction is
--                       recoverable from data the row already holds, which
--                       is why it does not need a value of its own.
--   DISPOSED-> DISPOSED exact.
--
-- FULLY_DEPRECIATED is reachable by no existing row, correctly: nothing has
-- ever depreciated, so nothing can be fully depreciated.

ALTER TABLE "assets" ALTER COLUMN "status" DROP DEFAULT;

ALTER TYPE "AssetStatus" RENAME TO "AssetStatus_old";

CREATE TYPE "AssetStatus" AS ENUM ('ACTIVE', 'FULLY_DEPRECIATED', 'DISPOSED');

ALTER TABLE "assets"
  ALTER COLUMN "status" TYPE "AssetStatus"
  USING (
    CASE "status"::text
      WHEN 'IN_USE'   THEN 'ACTIVE'
      WHEN 'IDLE'     THEN 'ACTIVE'
      WHEN 'SOLD'     THEN 'DISPOSED'
      WHEN 'DISPOSED' THEN 'DISPOSED'
    END
  )::"AssetStatus";

ALTER TABLE "assets" ALTER COLUMN "status" SET DEFAULT 'ACTIVE';

DROP TYPE "AssetStatus_old";

-- ══════════════════════════════════════════════════════════════════════
-- 9. depreciation_schedules
-- ══════════════════════════════════════════════════════════════════════
--
-- Mirrors `loan_schedules` column for column where the two mean the same
-- thing, deliberately: they are the same kind of object (a plan that
-- produces entries), and the loan version's shape has already survived
-- contact with an accrual job and TR-JOB-01.

CREATE TABLE "depreciation_schedules" (
  "id"                        UUID NOT NULL,
  "asset_id"                  UUID NOT NULL,
  "period_number"             INTEGER NOT NULL,
  "period_start"              DATE NOT NULL,
  "period_end"                DATE NOT NULL,
  "opening_book_value"        DECIMAL(18,2) NOT NULL,
  "depreciation_amount"       DECIMAL(18,2) NOT NULL,
  "accumulated_depreciation"  DECIMAL(18,2) NOT NULL,
  "closing_book_value"        DECIMAL(18,2) NOT NULL,
  "units_this_period"         DECIMAL(18,4),
  "governing_life"            "GoverningLife" NOT NULL DEFAULT 'USEFUL',
  "status"                    "AdjustmentStatus" NOT NULL DEFAULT 'SCHEDULED',
  "journal_entry_id"          UUID,
  "posted_at"                 TIMESTAMPTZ(3),
  "created_at"                TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "depreciation_schedules_pkey" PRIMARY KEY ("id")
);

-- THE idempotency constraint (TR-JOB-01). One schedule row, at most one
-- entry — enforced by the database, so a cron that fires twice, a retry, or
-- two operators running the command at the same second cannot post a period
-- twice even if every application-level guard were removed.
CREATE UNIQUE INDEX "depreciation_schedules_journal_entry_id_key"
  ON "depreciation_schedules" ("journal_entry_id");

-- One row per asset per period. A regeneration that tried to add a second
-- period 7 would be rejected here rather than producing two plans for one
-- month.
CREATE UNIQUE INDEX "depreciation_schedules_asset_id_period_number_key"
  ON "depreciation_schedules" ("asset_id", "period_number");

CREATE INDEX "depreciation_schedules_period_end_idx"
  ON "depreciation_schedules" ("period_end");

-- The posting job's exact query: every SCHEDULED row whose period has
-- ended, across all assets.
CREATE INDEX "depreciation_schedules_status_period_end_idx"
  ON "depreciation_schedules" ("status", "period_end");

ALTER TABLE "depreciation_schedules"
  ADD CONSTRAINT "depreciation_schedules_asset_id_fkey"
    FOREIGN KEY ("asset_id") REFERENCES "assets" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  -- ON DELETE SET NULL matches `loan_schedules_journal_entry_id_fkey` and
  -- is what Prisma generates for an optional relation. It is inert either
  -- way: Trigger 5 makes a journal entry immutable and nothing deletes one.
  ADD CONSTRAINT "depreciation_schedules_journal_entry_id_fkey"
    FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "depreciation_schedules"
  ADD CONSTRAINT "depreciation_schedules_period_number_positive" CHECK ("period_number" > 0),
  ADD CONSTRAINT "depreciation_schedules_period_ordered" CHECK ("period_end" >= "period_start"),
  -- Depreciation never runs backwards. A negative amount would be an
  -- appreciation, which this engine does not do and must not be able to
  -- express by accident.
  ADD CONSTRAINT "depreciation_schedules_amount_non_negative" CHECK ("depreciation_amount" >= 0),
  -- The arithmetic identity every row must satisfy, asserted by the
  -- database rather than trusted from the generator. INV-13 checks the
  -- ceiling across the ledger; this checks that a single row is internally
  -- coherent, which is a different and cheaper question.
  ADD CONSTRAINT "depreciation_schedules_closes_correctly"
    CHECK ("closing_book_value" = "opening_book_value" - "depreciation_amount"),
  -- A row is POSTED exactly when it has an entry. The two cannot drift.
  ADD CONSTRAINT "depreciation_schedules_posted_iff_entry" CHECK (
    ("status" = 'POSTED' AND "journal_entry_id" IS NOT NULL AND "posted_at" IS NOT NULL)
    OR ("status" <> 'POSTED' AND "journal_entry_id" IS NULL AND "posted_at" IS NULL)
  );

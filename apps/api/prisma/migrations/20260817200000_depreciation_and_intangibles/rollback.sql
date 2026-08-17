-- Rollback for 20260817200000_depreciation_and_intangibles
--
-- ── A GUARD FIRST, because this one can strand financial records ───────
--
-- Every POSTED depreciation schedule row has a journal entry behind it, and
-- that entry is IMMUTABLE (Trigger 5). Dropping the table would leave those
-- entries in the ledger with nothing to explain them: Depreciation Expense
-- debited, Accumulated Depreciation credited, and no plan on record saying
-- which asset or which period they belonged to — and then every disposal
-- afterwards would compute gain or loss against a book value nobody could
-- reconstruct.
--
-- So this refuses rather than guessing, exactly as 20260817180000's guard
-- does. The remedy is not to relax it. It is that real depreciation has
-- been recorded, and it must be REVERSED through the application (which
-- posts proper reversals, leaving both entries on the record) before the
-- plan that produced it can go.
--
-- SCHEDULED and SKIPPED rows are a different matter entirely: they have
-- posted nothing, so dropping them destroys a forecast and no history.

DO $$
DECLARE posted BIGINT;
BEGIN
  SELECT count(*) INTO posted FROM "depreciation_schedules" WHERE "status" = 'POSTED';

  IF posted > 0 THEN
    RAISE EXCEPTION
      'Cannot roll back the depreciation migration: % schedule row(s) have POSTED, each with an '
      'immutable journal entry behind it. Dropping them would leave those entries unexplained and '
      'every later disposal measuring against a book value that cannot be reconstructed. Reverse '
      'the depreciation through the application first.',
      posted
      USING ERRCODE = 'P0001';
  END IF;
END $$;

-- ── 1. depreciation_schedules ─────────────────────────────────────────
--
-- DROP TABLE takes the primary key, all four indexes, both foreign keys and
-- all five CHECK constraints with it — none exists on any other table.

DROP TABLE IF EXISTS "depreciation_schedules";

-- ── 2. AssetStatus back to IN_USE | IDLE | SOLD | DISPOSED ────────────
--
-- The forward mapping was deliberately lossless in both directions, and
-- this is where that pays: `in_use` restores the IN_USE/IDLE split that the
-- old enum carried, and `disposal_proceeds` restores the SOLD/DISPOSED one.
-- Neither has to be guessed.
--
-- FULLY_DEPRECIATED has no old-enum equivalent, because the old enum had no
-- way to say it. Such a row resolves by its operational state, which is the
-- only thing the old enum could have recorded about it anyway. The guard
-- above means no such row can have posted anything, so nothing financial
-- rides on the choice.

ALTER TABLE "assets" ALTER COLUMN "status" DROP DEFAULT;

ALTER TYPE "AssetStatus" RENAME TO "AssetStatus_new";

CREATE TYPE "AssetStatus" AS ENUM ('IN_USE', 'IDLE', 'SOLD', 'DISPOSED');

ALTER TABLE "assets"
  ALTER COLUMN "status" TYPE "AssetStatus"
  USING (
    CASE
      WHEN "status"::text = 'DISPOSED' AND coalesce("disposal_proceeds", 0) > 0 THEN 'SOLD'
      WHEN "status"::text = 'DISPOSED'                                          THEN 'DISPOSED'
      WHEN "in_use"                                                             THEN 'IN_USE'
      ELSE 'IDLE'
    END
  )::"AssetStatus";

ALTER TABLE "assets" ALTER COLUMN "status" SET DEFAULT 'IN_USE';

DROP TYPE "AssetStatus_new";

-- ── 3. The category enum column comes back ────────────────────────────
--
-- Restored BEFORE `category_id` is dropped, because the id is the only
-- thing that knows which category a row had. Added nullable, backfilled,
-- then locked — the same three-step discipline the forward migration used,
-- for the same reason.
--
-- The five INTANGIBLE categories the forward migration introduced have no
-- enum member, and cannot: the old enum was tangible-only. An asset in one
-- of them could not have existed before this migration, so restoring it is
-- not possible and pretending otherwise by mapping it to OTHER would file a
-- patent under 'OTHER' and call the rollback clean. It refuses instead.

DO $$
DECLARE intangible BIGINT;
BEGIN
  SELECT count(*) INTO intangible FROM "assets" WHERE "asset_class" = 'INTANGIBLE';

  IF intangible > 0 THEN
    RAISE EXCEPTION
      'Cannot roll back the depreciation migration: % intangible asset(s) exist. The AssetCategory '
      'enum this rollback restores has no member that can hold a patent, copyright, trademark, '
      'licence or software asset, so their classification cannot be preserved. Archive or remove '
      'them through the application first.',
      intangible
      USING ERRCODE = 'P0001';
  END IF;
END $$;

CREATE TYPE "AssetCategory" AS ENUM ('EQUIPMENT', 'FURNITURE', 'ELECTRONICS', 'VEHICLE', 'OTHER');

ALTER TABLE "assets" ADD COLUMN "category" "AssetCategory";

UPDATE "assets" a
   SET "category" = c."name"::"AssetCategory"
  FROM "asset_categories" c
 WHERE c."id" = a."category_id"
   AND c."name" IN ('EQUIPMENT', 'FURNITURE', 'ELECTRONICS', 'VEHICLE', 'OTHER');

DO $$
DECLARE unmapped BIGINT;
BEGIN
  SELECT count(*) INTO unmapped FROM "assets" WHERE "category" IS NULL;

  IF unmapped > 0 THEN
    RAISE EXCEPTION
      'Cannot roll back the depreciation migration: % asset(s) sit in a user-created category with '
      'no AssetCategory enum member. Re-classify them into EQUIPMENT, FURNITURE, ELECTRONICS, '
      'VEHICLE or OTHER through the application first.',
      unmapped
      USING ERRCODE = 'P0001';
  END IF;
END $$;

ALTER TABLE "assets" ALTER COLUMN "category" SET NOT NULL;

-- ── 4. The columns this migration added ───────────────────────────────
--
-- DROP COLUMN takes each column's constraints, foreign keys and indexes
-- with it, so the four CHECKs, the four FKs and the three indexes added
-- forward all go here without being named.

ALTER TABLE "assets"
  DROP COLUMN "asset_number",
  DROP COLUMN "description",
  DROP COLUMN "asset_class",
  DROP COLUMN "category_id",
  DROP COLUMN "in_use",
  DROP COLUMN "in_service_date",
  DROP COLUMN "salvage_value",
  DROP COLUMN "useful_life_months",
  DROP COLUMN "legal_life_months",
  DROP COLUMN "depreciation_method",
  DROP COLUMN "total_expected_units",
  DROP COLUMN "asset_account_id",
  DROP COLUMN "accumulated_account_id",
  DROP COLUMN "expense_account_id",
  DROP COLUMN "disposal_date";

-- `assets_status_idx` is on a column that survives, so it is NOT taken by
-- any DROP COLUMN above and has to go by name.
DROP INDEX IF EXISTS "assets_status_idx";

-- ── 5. asset_categories and the three new enums ───────────────────────

DROP TABLE IF EXISTS "asset_categories";

DROP TYPE IF EXISTS "GoverningLife";
DROP TYPE IF EXISTS "DepreciationMethod";
DROP TYPE IF EXISTS "AssetClass";

-- ── 6. The four accounts ──────────────────────────────────────────────
--
-- Removed only if NOTHING was ever posted to them. An account with journal
-- lines against it is not this migration's to delete: those lines are
-- immutable, and an account they reference must keep existing or every
-- report that resolves them breaks.
--
-- The guard at the top already refuses while any depreciation has POSTED,
-- but a reversed posting leaves its lines behind — reversal adds an
-- opposite entry, it never removes the original — so these accounts can
-- legitimately still carry history here. Left in place in that case, and
-- harmlessly so: an account nothing resolves is inert, whereas a missing
-- one referenced by a line is a broken read.
--
-- The contra pointers are cleared first, because 1550 points at 1500 and
-- 1650 points at 1600, and 1600 is itself one of the rows being removed.

UPDATE "accounts"
   SET "contra_of_account_id" = NULL
 WHERE "system_role" IN ('ACCUMULATED_DEPRECIATION', 'ACCUMULATED_AMORTIZATION');

DELETE FROM "accounts"
 WHERE "code" IN ('1550', '1600', '1650', '6750')
   AND "system_role" IN ('ACCUMULATED_DEPRECIATION', 'INTANGIBLE_ASSET',
                         'ACCUMULATED_AMORTIZATION', 'AMORTIZATION_EXPENSE')
   AND NOT EXISTS (
     SELECT 1 FROM "journal_lines" WHERE "journal_lines"."account_id" = "accounts"."id"
   );

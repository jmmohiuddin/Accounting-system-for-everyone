-- Rollback for 20260817110000_retire_other_account_type
--
-- Restores the sixth `AccountType` value and puts the four system accounts
-- back on it. Steps run in reverse: the enum has to regain `OTHER` before
-- any row can be set to it.
--
-- ── What is and is not recoverable ─────────────────────────────────────
--
-- RECOVERABLE, exactly: the four accounts the forward migration was written
-- for. Each is identified by its semantic ROLE (TR-COA-01), not by code, so
-- a renumbered chart rolls back correctly too.
--
-- NOT recoverable: an account a business created ITSELF as `OTHER`. The
-- forward migration retyped it to REVENUE and the column holds one value,
-- so nothing on the row records that it used to be OTHER. This rollback
-- leaves such an account as REVENUE — the classification TRD §4.3 says it
-- should have anyway, credit-normal either way, and with its
-- `income_statement_class` set to NON_OPERATING by the forward migration so
-- it still reports under Other Income. It is stated here rather than
-- silently accepted: a rollback that quietly loses information is worth
-- knowing about even when what it loses is a label the design no longer
-- has a use for.
--
-- Also not reverted: `income_statement_class = 'NON_OPERATING'` written by
-- forward step 1. It is the correct classification for those accounts under
-- either type, it was NULL before only because the type carried the meaning
-- instead, and restoring NULL would put a non-operating gain into operating
-- revenue on any statement rendered while rolled back.

-- ── 1. Recreate the enum WITH `OTHER` ──────────────────────────────────
--
-- `OTHER` is appended last, matching the original declaration in
-- 20260717200419_phase_1a_core_ledger: enum sort order is part of the type,
-- and ORDER BY on this column would otherwise differ from a database that
-- never ran either migration.
ALTER TYPE "AccountType" RENAME TO "AccountType_without_other";

CREATE TYPE "AccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE', 'OTHER');

ALTER TABLE "accounts"
  ALTER COLUMN "type" TYPE "AccountType" USING ("type"::text::"AccountType");

DROP TYPE "AccountType_without_other";

-- ── 2. Put the four system accounts back on `OTHER` ────────────────────
UPDATE "accounts"
   SET "type" = 'OTHER'
 WHERE "system_role" IN ('INCOME_SUMMARY', 'GAIN_ON_DISPOSAL', 'OTHER_INCOME', 'INTEREST_INCOME');

-- ── 3. Recompile the trigger functions ─────────────────────────────────
--
-- Same reasoning as forward step 5, and needed for the same reason: this
-- rollback also drops the type whose OID two PL/pgSQL functions have
-- compiled into every session that has run them.
DO $$
DECLARE fn record;
BEGIN
  FOR fn IN
    SELECT pg_get_functiondef(p.oid) AS def
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')
       AND p.prosrc LIKE '%AccountType%'
  LOOP
    EXECUTE fn.def;
  END LOOP;
END $$;

-- Rollback for 20260817150000_manual_journal_entry_type
--
-- Steps run in reverse order of the forward migration, with one addition
-- that has no forward counterpart: a GUARD, because this rollback can
-- destroy data and the forward migration could not.
--
-- ── What is and is not recoverable ────────────────────────────────────
--
-- The SCHEMA comes back exactly: the enum loses its seventh value and
-- Trigger 2 returns to its six-member allow-list, byte-for-byte as
-- 20260817130000 left it.
--
-- Any journal entry actually POSTED as MANUAL_JOURNAL is a different
-- matter, and the guard below refuses rather than guessing. Journal entries
-- are immutable (BR-02, Trigger 5), so retyping such a row to
-- FORMAL_EQUITY_ADJUSTMENT to make the cast succeed would be falsifying a
-- financial record — and a table rewrite does not fire Trigger 5, so
-- nothing in the database would stop it. That is the exact trap
-- 20260817130000's own guard was written for, and this is the same trap
-- with the arrow reversed: that migration refused to REMOVE values a ledger
-- still used, and this refuses to remove a value a ledger has started
-- using.
--
-- If the guard fires, the answer is not to relax it. It is that real manual
-- entries exist, and the type that describes them cannot be withdrawn while
-- they do.

-- ── 1. GUARD — refuse against a ledger that has used the type ───────────

DO $$
DECLARE stranded BIGINT;
BEGIN
  SELECT count(*) INTO stranded
    FROM "journal_entries"
   WHERE "entry_type"::text = 'MANUAL_JOURNAL';

  IF stranded > 0 THEN
    RAISE EXCEPTION
      'Cannot withdraw MANUAL_JOURNAL: % journal entries are posted under it, and the journal '
      'is immutable so they cannot be retyped. Reverse them through the application before '
      'rolling this migration back.',
      stranded
      USING ERRCODE = 'P0001';
  END IF;
END $$;

-- ── 2. TRIGGER 2 — restore the six-member allow-list ───────────────────
--
-- Byte-for-byte the definition installed by
-- 20260817130000_retire_fifty_fifty_profit_allocation, including its
-- enum-typed local. The `::text` comparison the forward migration
-- introduced was only ever needed to reference a value added in the same
-- transaction; on the way back there is no such value, so the original form
-- is restored rather than an improvement on it.
--
-- Replaced BEFORE the type is recreated in step 3, matching the forward
-- order — step 4's recompile is what settles the cached OIDs either way.

CREATE OR REPLACE FUNCTION enforce_equity_change_rule()
RETURNS TRIGGER AS $$
DECLARE
  acct_type  "AccountType";
  entry_type "JournalEntryType";
BEGIN
  SELECT type INTO acct_type FROM accounts WHERE id = NEW.account_id;

  IF acct_type = 'EQUITY' THEN
    SELECT je.entry_type INTO entry_type
      FROM journal_entries je WHERE je.id = NEW.journal_entry_id;

    IF entry_type NOT IN (
      'CAPITAL_CONTRIBUTION', 'CAPITAL_RETURN', 'PROFIT_WITHDRAWAL',
      'FORMAL_EQUITY_ADJUSTMENT', 'OPENING_BALANCE', 'REVERSAL'
    ) THEN
      RAISE EXCEPTION 'BR-24 violation: entry type % may not post to equity account % (Equity Change Rule)',
        entry_type, NEW.account_id
        USING ERRCODE = 'P0002';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ── 3. Remove the value from JournalEntryType ──────────────────────────
--
-- PostgreSQL cannot drop a value from an enum in place, so the type is
-- recreated and its one dependent column re-pointed at it — the same dance,
-- against the same single column, as step 3 of 20260817130000.
-- `journal_entries.entry_type` remains the only column of this type; it has
-- no DEFAULT and no CHECK, and `journal_entries_entry_type_idx` is rebuilt
-- automatically by the ALTER COLUMN ... TYPE rewrite.
--
-- The thirteen values are in their original declaration order from
-- 20260717200419_phase_1a_core_ledger as narrowed by 20260817130000 — enum
-- sort order is part of the type, so a rollback that reordered them would
-- leave ORDER BY behaving differently from a forward-only build.

ALTER TYPE "JournalEntryType" RENAME TO "JournalEntryType_with_manual";

CREATE TYPE "JournalEntryType" AS ENUM (
  'REVENUE',
  'EXPENSE',
  'CAPITAL_CONTRIBUTION',
  'CAPITAL_RETURN',
  'PROFIT_WITHDRAWAL',
  'FORMAL_EQUITY_ADJUSTMENT',
  'TRANSFER',
  'ASSET_CONVERSION',
  'ASSET_DISPOSAL',
  'FOUNDER_LOAN',
  'FOUNDER_LOAN_REPAYMENT',
  'OPENING_BALANCE',
  'REVERSAL'
);

ALTER TABLE "journal_entries"
  ALTER COLUMN "entry_type" TYPE "JournalEntryType"
  USING ("entry_type"::text::"JournalEntryType");

DROP TYPE "JournalEntryType_with_manual";

-- ── 4. Force every session to recompile the trigger functions ──────────
--
-- Step 3 dropped the type every one of these functions was compiled
-- against. A session holding a cached copy would fail its next posting with
-- "cache lookup failed for type" — the ledger refusing writes during a
-- deploy for a reason nothing in the application would explain.

DO $$
DECLARE fn record;
BEGIN
  FOR fn IN
    SELECT pg_get_functiondef(p.oid) AS def
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')
       AND (p.prosrc LIKE '%JournalEntryType%' OR p.prosrc LIKE '%entry_type%')
  LOOP
    EXECUTE fn.def;
  END LOOP;
END $$;

-- Rollback for 20260817130000_retire_fifty_fifty_profit_allocation
--
-- Restores PROFIT_ALLOCATION and LOSS_ALLOCATION to `JournalEntryType` and
-- puts them back on Trigger 2's allow-list. Steps run in reverse: the enum
-- has to regain both values before any function body may name them.
--
-- ── What is and is not recoverable ─────────────────────────────────────
--
-- FULLY recoverable, because nothing was lost. The forward migration
-- REFUSES to run if a single journal entry uses either value (forward step
-- 1's guard), so by construction it can only ever have run against a ledger
-- where both values were unused. There is no data to restore — only the
-- type and the allow-list, both of which come back exactly as they were.
--
-- What this rollback does NOT bring back is the 50/50 engine itself:
-- `EquityEngine.allocateProfitOrLoss` and `splitProfitOrLoss50_50` are
-- deleted in the same commit and live in git, not in the database. Rolling
-- back the schema restores the ABILITY to record an allocation entry; it
-- does not restore any code that would write one. That is the intended
-- asymmetry — the schema is being un-blocked, not the superseded rule
-- reinstated.

-- ── 1. Recreate the enum WITH both allocation values ───────────────────
--
-- Both are reinserted at their ORIGINAL positions (5th and 6th), matching
-- the declaration in 20260717200419_phase_1a_core_ledger rather than being
-- appended: enum sort order is part of the type, and appending would leave
-- `ORDER BY entry_type` differing from a database that never ran either
-- migration.
--
-- Same mechanics as the forward step: one dependent column
-- (`journal_entries.entry_type`), no default, no CHECK, and
-- `journal_entries_entry_type_idx` rebuilt automatically by the rewrite.
ALTER TYPE "JournalEntryType" RENAME TO "JournalEntryType_without_allocation";

CREATE TYPE "JournalEntryType" AS ENUM (
  'REVENUE',
  'EXPENSE',
  'CAPITAL_CONTRIBUTION',
  'CAPITAL_RETURN',
  'PROFIT_ALLOCATION',
  'LOSS_ALLOCATION',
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

DROP TYPE "JournalEntryType_without_allocation";

-- ── 2. Restore Trigger 2's original allow-list ─────────────────────────
--
-- Byte-for-byte the definition that stood before the forward migration
-- (prisma/triggers.sql, Trigger 2 — Equity Change Rule, BR-24). The rule
-- itself never changed; only two members of its list did.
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
      'CAPITAL_CONTRIBUTION', 'CAPITAL_RETURN', 'PROFIT_ALLOCATION',
      'LOSS_ALLOCATION', 'PROFIT_WITHDRAWAL', 'FORMAL_EQUITY_ADJUSTMENT',
      'OPENING_BALANCE', 'REVERSAL'
    ) THEN
      RAISE EXCEPTION 'BR-24 violation: entry type % may not post to equity account % (Equity Change Rule)',
        entry_type, NEW.account_id
        USING ERRCODE = 'P0002';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ── 3. Recompile the PL/pgSQL trigger functions ────────────────────────
--
-- Same reasoning as forward step 4, and needed for the same reason: this
-- rollback also drops the type whose OID every session that has run
-- `enforce_equity_change_rule`, `enforce_two_check_rule` or
-- `enforce_atomic_reversal` has compiled into its cached form.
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

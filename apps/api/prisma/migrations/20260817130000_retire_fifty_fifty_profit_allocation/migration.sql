-- Retire the 50/50 Profit/Loss Allocation sweep (PRD §11.6 supersedes the
-- fixed two-founder governance rule, old SEC-01)
--
-- ── What was wrong ─────────────────────────────────────────────────────
--
-- TWO engines drained the SAME Income Summary account, and neither knew
-- about the other:
--
--   * Equity Engine's `allocateProfitOrLoss` (services/equity-engine)
--     debited Income Summary for the whole net and credited the two
--     founders' PROFIT_SHARE accounts 50/50, leaving only the rounding
--     residual for Retained Earnings. It hard-threw unless the business had
--     EXACTLY two owners.
--   * Close Service's step 3 (FR-142, services/close-service) debits Income
--     Summary and credits Retained Earnings — the correct four-step close.
--
-- Running both would credit one period's net income to equity TWICE and
-- leave Income Summary at minus one period's profit. The sweep was never
-- reachable — no route called it — so no ledger has been corrupted; it was
-- a trap, not a live defect, and the guard in step 1 below asserts that.
--
-- PRD §11.6 supersedes the fixed 50/50 two-founder rule. Close Service
-- wins, and the service-layer half of this retirement (deleting
-- `allocateProfitOrLoss` and `splitProfitOrLoss50_50`) has already landed.
-- This migration removes what the DATA MODEL still encodes of the old rule.
--
-- ── What this migration does NOT do ────────────────────────────────────
--
-- It does not build N-owner equity (PRD §11.4: arbitrary ownership
-- percentages with a sum-to-100 invariant). That needs an `Owner` model
-- entangled with multi-tenancy, which is formally deferred. Nothing here
-- forecloses it — see the notes on `accounts.founder_id` and
-- `journal_entries.source_entry_id` at the bottom.

-- ═══════════════════════════════════════════════════════════════════════
-- 1. GUARD — refuse to run against a ledger that used the old sweep
-- ═══════════════════════════════════════════════════════════════════════
--
-- Step 3 recreates the enum and casts the column through `text`. If any row
-- still holds one of the two retired values, that cast fails with a bare
-- "invalid input value for enum" during a deploy, naming neither the rule
-- nor the remedy. Worse would be a migration that "helpfully" retyped those
-- rows to something else: journal entries are immutable (BR-02, Trigger 5),
-- an allocation entry that becomes a FORMAL_EQUITY_ADJUSTMENT is a
-- falsified record, and a table rewrite does not fire Trigger 5 — so
-- nothing would stop it. The migration therefore stops instead, loudly.
--
-- If this ever fires, the answer is NOT to relax the guard. It is that the
-- ledger contains real allocation history, which must be reversed through
-- the application (BR-26 / Trigger 4 reverses the sweep atomically with its
-- source entry) before the type that describes it can be retired.
DO $$
DECLARE stranded BIGINT;
BEGIN
  SELECT count(*) INTO stranded
    FROM "journal_entries"
   WHERE "entry_type" IN ('PROFIT_ALLOCATION', 'LOSS_ALLOCATION');

  IF stranded > 0 THEN
    RAISE EXCEPTION
      'Cannot retire PROFIT_ALLOCATION/LOSS_ALLOCATION: % journal entries still use them. '
      'Reverse the allocation sweeps through the application (BR-26) before running this migration.',
      stranded
      USING ERRCODE = 'P0001';
  END IF;
END $$;

-- ═══════════════════════════════════════════════════════════════════════
-- 2. TRIGGER 2 — narrow the Equity Change Rule's allow-list
-- ═══════════════════════════════════════════════════════════════════════
--
-- Trigger 2 (BR-24) says: a journal line may touch an EQUITY account ONLY
-- if its parent entry is one of a fixed set of types. That rule is NOT the
-- 50/50 rule and is NOT superseded — it is the reason an EXPENSE cannot
-- quietly post into retained earnings, and it is what makes Income Summary
-- (now EQUITY-typed, see 20260817110000) unwritable except by the close.
-- The allow-list MECHANISM stays exactly as it is.
--
-- What is superseded is two MEMBERS of that list. PROFIT_ALLOCATION and
-- LOSS_ALLOCATION are on it for one reason only: they are the entry types
-- the 50/50 sweep posted. With the sweep gone, leaving them on the list
-- keeps open a door that only the retired engine ever walked through — and
-- a door into per-founder equity accounts is precisely the door the double
-- allocation came through.
--
-- Every other member is still load-bearing and is left untouched:
--   CAPITAL_CONTRIBUTION, CAPITAL_RETURN, PROFIT_WITHDRAWAL — Equity
--     Engine's three surviving owner-initiated movements;
--   FORMAL_EQUITY_ADJUSTMENT — how all four closing entries post
--     (close.service.ts CLOSING_ENTRY_TYPE), so removing it would break the
--     close outright;
--   OPENING_BALANCE — seeds Retained Earnings and an owner's opening
--     Profit Share at setup;
--   REVERSAL — must be able to undo any of the above.
--
-- Replaced here rather than only in prisma/triggers.sql because the live
-- triggers were applied through the migrations; triggers.sql is the
-- reference copy and is updated to match in the same commit.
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

-- Deliberately NOT touched: Trigger 3 (the Two-Check Rule). Its money-
-- location floor (BR-19) and its two equity floors (WD-02's Profit Share
-- floor, BR-25's Capital Return cap) are live invariants that have nothing
-- to do with how profit is allocated. Trigger 3 does mention
-- LOSS_ALLOCATION — but only in a COMMENT explaining why a loss is exempt
-- from the Profit Share floor; no branch of its body tests for either
-- retired value, so it needs no code change here. Its comment is corrected
-- in prisma/triggers.sql in the same commit.
--
-- Also deliberately NOT touched: Trigger 4 (Atomic Reversal, BR-26). Its
-- header names the Profit/Loss Allocation, but its body is entirely
-- entry-type-agnostic: it fires on any REVERSAL and looks for ANY entry
-- linked by `source_entry_id`. That is a general "a derived entry must be
-- reversed with the entry it derives from" rule, and it stays correct with
-- zero producers today and correct again for whatever writes
-- `source_entry_id` next.

-- ═══════════════════════════════════════════════════════════════════════
-- 3. Remove the two values from JournalEntryType
-- ═══════════════════════════════════════════════════════════════════════
--
-- PostgreSQL cannot drop a value from an enum in place, so the type is
-- recreated and its one dependent column is re-pointed at it.
-- `journal_entries.entry_type` is the ONLY column of this type (schema.prisma
-- declares it once; verified against pg_attribute). It has no DEFAULT and no
-- CHECK constraint. It does carry `journal_entries_entry_type_idx`
-- (20260817051354_add_journal_performance_indexes) — ALTER COLUMN ... TYPE
-- rewrites the table and rebuilds dependent indexes automatically, so the
-- index needs no explicit handling and survives with the same name.
--
-- The remaining values keep their original declaration order from
-- 20260717200419_phase_1a_core_ledger, minus the two removed. Enum sort
-- order is part of the type, and any ORDER BY on this column would
-- otherwise differ from a database built fresh from these migrations.
ALTER TYPE "JournalEntryType" RENAME TO "JournalEntryType_with_allocation";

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

DROP TYPE "JournalEntryType_with_allocation";

-- ═══════════════════════════════════════════════════════════════════════
-- 4. Force every session to recompile the PL/pgSQL trigger functions
-- ═══════════════════════════════════════════════════════════════════════
--
-- Same hazard, and same remedy, as step 5 of 20260817110000: PL/pgSQL
-- compiles a function once per session and BAKES the type's OID into that
-- compiled form. A connection that had already executed
-- `enforce_equity_change_rule`, `enforce_two_check_rule` or
-- `enforce_atomic_reversal` would keep the OID of the type step 3 just
-- dropped, and its next posting would fail with "cache lookup failed for
-- type" — the ledger refusing writes, during a deploy, for a reason nothing
-- in the application would explain.
--
-- Replacing a function with its own identical definition bumps its pg_proc
-- row, which is the signal PL/pgSQL checks before reusing a compiled
-- function. `pg_get_functiondef` emits the definition EXACTLY as it now
-- stands — including step 2's narrowed allow-list — so the bodies are not
-- copied into this file, where they could drift from triggers.sql.
--
-- Matched on both the type name and the column name: a function may name
-- the type only through `NEW.entry_type` (enforce_atomic_reversal does
-- exactly that) and would be missed by a type-name-only match.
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

-- ═══════════════════════════════════════════════════════════════════════
-- Left in place on purpose — the N-owner path (PRD §11.4) runs through it
-- ═══════════════════════════════════════════════════════════════════════
--
-- `accounts.founder_id` and the per-founder CAPITAL / PROFIT_SHARE accounts
-- are NOT part of the 50/50 rule and are not removed. They are the model of
-- "this equity belongs to this owner", which N-owner equity needs MORE of,
-- not less. The partial unique indexes on `system_role` already allow one
-- OWNER_CAPITAL and one OWNER_DRAWINGS per founder with no cap on the
-- number of founders (TR-COA-03) — the two-founder limit lived only in the
-- application code that has now been deleted, never in these columns.
--
-- `journal_entries.source_entry_id` (and its `AllocationSweep` self-relation)
-- likewise stays. Its schema comment describes it as the allocation sweep's
-- back-pointer, but it is the generic link Trigger 4 reads, Journal Posting
-- Service still accepts, and the referential-integrity check in
-- src/verification/ledger-verification.ts still validates. It simply has no
-- producer at the moment; only its comment is stale.

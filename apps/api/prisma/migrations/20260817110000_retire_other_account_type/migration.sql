-- Retire AccountType.OTHER (Document 3 / TRD §4.3, tracked as §14.2 M2)
--
-- ── What was wrong ─────────────────────────────────────────────────────
--
-- The chart carried a sixth account type, `OTHER`, on four accounts:
--
--   3900  P&L Summary (Clearing)     INCOME_SUMMARY
--   7100  Gain on Asset Disposal     GAIN_ON_DISPOSAL
--   7200  Other Income               OTHER_INCOME
--   7300  Interest Income            INTEREST_INCOME
--
-- Three consumers disagreed about what those accounts were, and the
-- disagreement was silent:
--
--   * the Income Statement counted `OTHER` in net income;
--   * the period close swept only `REVENUE` and `EXPENSE`, so an `OTHER`
--     balance was never closed into equity;
--   * INV-09 (retained-earnings roll-forward) re-derived net income the
--     CLOSE's way, so it agreed with the close and PASSED — on books whose
--     own published Income Statement reported a larger profit than equity
--     had ever received;
--   * INV-15 swept the same two types, so the stranded balance was never
--     reported either.
--
-- The consequence for any period containing a gain on disposal, interest
-- income or other income is that retained earnings moves by LESS than the
-- profit the statement published, the difference rides forward into the
-- next year and compounds, and every check the system owns reports that
-- the books are correct. Both write paths are live today
-- (MoneyDepositService credits OTHER_INCOME; AssetRegisterService resolves
-- GAIN_ON_DISPOSAL) — the balances are zero only because no such
-- transaction has been recorded yet.
--
-- ── What this migration does (TRD §4.3, verbatim) ──────────────────────
--
--   "Gains and other income become REVENUE; the clearing account becomes
--    EQUITY with systemRole = INCOME_SUMMARY. Five types, exactly as the
--    source describes."
--
-- No balance changes direction: `OTHER` was credit-normal, and so are both
-- `REVENUE` and `EQUITY`. Every figure already in the ledger reads exactly
-- the same after this migration as before it; what changes is which SET
-- each account belongs to, and therefore whether the close sweeps it.
--
-- After this, the close's set (`type = 'REVENUE' OR type = 'EXPENSE'`) and
-- the Income Statement's set are the SAME set, derived from the same
-- column. That equality is the fix; the enum change is what makes it
-- impossible to reintroduce the third definition.

-- ── 1. Preserve statement placement before the type that implied it is
--       gone ────────────────────────────────────────────────────────────
--
-- An `OTHER` account was ALWAYS reported under Other Income / Other
-- Expenses, by virtue of its type. Typed `REVENUE`, placement comes from
-- `income_statement_class` instead — so an OTHER account that never had one
-- set gets NON_OPERATING now, which is what its type used to mean. Without
-- this, a business's own 7xxx account would silently be promoted into Sales
-- and would flatter gross margin (F-34 computes margin on net sales).
--
-- The three seeded accounts already carry NON_OPERATING; this is for any
-- account a business added itself.
UPDATE "accounts"
   SET "income_statement_class" = 'NON_OPERATING'
 WHERE "type" = 'OTHER'
   AND "income_statement_class" IS NULL
   AND ("system_role" IS NULL OR "system_role" <> 'INCOME_SUMMARY');

-- ── 2. The clearing account becomes EQUITY ─────────────────────────────
--
-- Matched by ROLE, never by code (TR-COA-01) — a business may have
-- renumbered 3900 to anything.
--
-- Income Summary is not a temporary account and must never be swept by the
-- close as one; it is the account the close clears THROUGH. EQUITY keeps it
-- outside `type IN ('REVENUE','EXPENSE')`, which is exactly where it has to
-- sit, and INV-15 continues to assert it is zero under its own separate
-- query keyed on the role.
--
-- Being EQUITY brings it under Trigger 2 (the Equity Change Rule, BR-24),
-- which rejects any line touching an EQUITY account unless its entry is one
-- of eight permitted types. The closing entries post as
-- FORMAL_EQUITY_ADJUSTMENT and a reopen posts as REVERSAL — both are on
-- that list, and they are the only paths that write to this account. So the
-- reclassification does not merely survive Trigger 2; it puts the clearing
-- account under a rule that now REJECTS any ad-hoc posting into it.
UPDATE "accounts"
   SET "type" = 'EQUITY'
 WHERE "type" = 'OTHER'
   AND "system_role" = 'INCOME_SUMMARY';

-- ── 3. Everything else typed OTHER becomes REVENUE ─────────────────────
--
-- Deliberately unconditional rather than a list of the three known roles:
-- a business may have created its own account in the 7000 block, and
-- leaving even one row typed OTHER would make step 4 fail — which is the
-- correct outcome, but a far worse one than reclassifying it the way TRD
-- §4.3 says to. Credit-normal before and after, so its balance is
-- unchanged in both magnitude and sign.
UPDATE "accounts"
   SET "type" = 'REVENUE'
 WHERE "type" = 'OTHER';

-- ── 4. Remove the value from the enum ──────────────────────────────────
--
-- PostgreSQL cannot drop a value from an enum in place, so the type is
-- recreated and the one dependent column (accounts.type — verified via
-- pg_attribute; there are no views, defaults, indexes or constraints on
-- this type) is re-pointed at it.
ALTER TYPE "AccountType" RENAME TO "AccountType_retired_other";

CREATE TYPE "AccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE');

ALTER TABLE "accounts"
  ALTER COLUMN "type" TYPE "AccountType" USING ("type"::text::"AccountType");

DROP TYPE "AccountType_retired_other";

-- ── 5. Force every session to recompile the trigger functions ──────────
--
-- Two PL/pgSQL functions in prisma/triggers.sql declare local variables of
-- type "AccountType" (`enforce_equity_change_rule`, `enforce_two_check_rule`).
-- PL/pgSQL compiles a function once per session and BAKES THE TYPE'S OID
-- into that compiled form. A connection that had already executed either
-- function before this migration ran would keep the OID of the type step 4
-- just dropped, and its next posting would fail with "cache lookup failed
-- for type" — the ledger refusing writes, during a deploy, for a reason
-- nothing in the application would explain.
--
-- Replacing a function with its own identical definition bumps its pg_proc
-- row, which is the signal PL/pgSQL checks before reusing a compiled
-- function. Every session recompiles on next call and picks up the new
-- type. `pg_get_functiondef` emits `CREATE OR REPLACE FUNCTION ...`, so
-- this re-applies each definition EXACTLY as it stands — the bodies are not
-- copied into this file, where they could drift from triggers.sql.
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

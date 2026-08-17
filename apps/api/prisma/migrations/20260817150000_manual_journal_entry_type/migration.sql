-- MANUAL_JOURNAL — an entry type for the hand-written multi-line entry (FR-40)
--
-- ── What was wrong ─────────────────────────────────────────────────────
--
-- `POST /journal/manual-entry` posts whatever lines an accountant writes,
-- and it had no honest type to post them under. It used
-- FORMAL_EQUITY_ADJUSTMENT, for a reason that was real: Trigger 2 (BR-24)
-- refuses any line on an EQUITY account unless its parent entry is one of
-- six types, and of those six, five name a specific mechanism the product
-- has its own action for. FORMAL_EQUITY_ADJUSTMENT was the only member
-- meaning "a deliberate, reasoned movement" without already meaning
-- something else.
--
-- The cost was a permanent lie in the record. A manual entry that debits
-- Prepayments and credits Bank touches no equity account at all, and the
-- journal listed it as "Formal Equity Adjustment". Journal entries are
-- IMMUTABLE (Trigger 5), so that mislabel cannot be corrected later — it
-- sits forever in a record whose entire value is that it says what
-- happened.
--
-- This migration gives that entry its own name.

-- ═══════════════════════════════════════════════════════════════════════
-- 1. The new value
-- ═══════════════════════════════════════════════════════════════════════
--
-- Appended, not inserted. Enum sort order is part of the type, and every
-- prior migration that recreated `JournalEntryType` preserved declaration
-- order precisely so an ORDER BY on this column cannot differ between a
-- database built by migration and one built fresh. A new value goes on the
-- end for the same reason.

ALTER TYPE "JournalEntryType" ADD VALUE 'MANUAL_JOURNAL';

-- ═══════════════════════════════════════════════════════════════════════
-- 2. TRIGGER 2 — widen the Equity Change Rule's allow-list to seven
-- ═══════════════════════════════════════════════════════════════════════
--
-- Without this the migration would be a REGRESSION rather than a fix: a
-- manual entry that reclassifies between two equity accounts posts today
-- (as FORMAL_EQUITY_ADJUSTMENT) and would stop posting the moment the
-- service switched to the new type. The allow-list mechanism is untouched
-- and every existing member stays; this adds one.
--
-- MANUAL_JOURNAL belongs on the list for the same reason
-- FORMAL_EQUITY_ADJUSTMENT does: it is a deliberate, reasoned movement,
-- and the service that posts it makes `reason` MANDATORY (Manual Journal
-- Entry Service — the field is required in the request schema, unlike
-- every other posting action, precisely because this is the one entry
-- whose meaning is not implied by its shape).
--
-- ── Why the comparison is on ::text ────────────────────────────────────
--
-- PostgreSQL forbids USING an enum value added by `ALTER TYPE ... ADD
-- VALUE` in the same transaction that added it, and Prisma runs each
-- migration in one transaction. Comparing as text sidesteps that entirely
-- and is why step 1 and step 2 can live in one migration. Exactly the
-- device, and the reason, recorded in
-- 20260817060000_fiscal_period_lock_enforcement for `status::text`.

CREATE OR REPLACE FUNCTION enforce_equity_change_rule()
RETURNS TRIGGER AS $$
DECLARE
  acct_type  "AccountType";
  entry_type TEXT;
BEGIN
  SELECT type INTO acct_type FROM accounts WHERE id = NEW.account_id;

  IF acct_type = 'EQUITY' THEN
    SELECT je.entry_type::text INTO entry_type
      FROM journal_entries je WHERE je.id = NEW.journal_entry_id;

    IF entry_type NOT IN (
      'CAPITAL_CONTRIBUTION', 'CAPITAL_RETURN', 'PROFIT_WITHDRAWAL',
      'FORMAL_EQUITY_ADJUSTMENT', 'OPENING_BALANCE', 'REVERSAL',
      'MANUAL_JOURNAL'
    ) THEN
      RAISE EXCEPTION 'BR-24 violation: entry type % may not post to equity account % (Equity Change Rule)',
        entry_type, NEW.account_id
        USING ERRCODE = 'P0002';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ═══════════════════════════════════════════════════════════════════════
-- 3. TRIGGER 3 — a SETTLED PRODUCT DECISION (ratified 2026-08-17)
-- ═══════════════════════════════════════════════════════════════════════
--
-- READ THIS BEFORE CHANGING ANYTHING IN enforce_two_check_rule.
--
-- Adding a seventh member to the equity allow-list forced a question the
-- previous six had each already answered for themselves, and it was not
-- allowed to default. It was put to the product owner and RULED ON —
-- 2026-08-17 — on the reasoning set out below, reason 2 being the one that
-- carried it. What follows is a decision that was taken, not a proposal.
--
-- Trigger 3 carries three floors:
--
--   (a) BR-19, the Money Location floor — no money location may go
--       negative. Scoped to NO entry type: it applies to every posting
--       uniformly, and MANUAL_JOURNAL is covered by it exactly like
--       everything else. NOTHING BELOW CHANGES THAT. A manual entry cannot
--       spend money that is not there, and there is a test proving it does
--       not (manual-entry.service.test.ts, "refuses an entry that would
--       take a money location below zero").
--
--   (b) WD-02, the Profit Share floor — scoped to PROFIT_WITHDRAWAL only.
--   (c) BR-25, the Capital Return cap  — scoped to CAPITAL_RETURN only.
--
-- The question was whether (b) and (c) should also bind MANUAL_JOURNAL.
--
-- ── THE RULING (2026-08-17): THEY DO NOT ───────────────────────────────
--
-- Three reasons, in order of weight; the second is the one the ruling
-- turned on.
--
-- 1. THE FLOORS ARE ACTION-SCOPED, NOT STATE-SCOPED. Trigger 3's own
--    header says a negative Profit Share is legitimate: "Loss Allocation is
--    deliberately EXEMPT from any equity floor — it must be able to take
--    Profit Share negative; that is the accurate reflection of accumulated
--    losses, not an error condition." The database therefore already holds
--    that the STATE is valid. What (b) and (c) forbid is a particular
--    founder-facing BUTTON being the thing that causes it — "Withdraw
--    Profit" and "Return Capital" must not over-withdraw. A manual journal
--    is not those buttons.
--
-- 2. REVERSAL IS ALREADY EXEMPT, AND IS ALREADY ON THE ALLOW-LIST. An
--    accountant can drive a Profit Share negative today by reversing a
--    capital contribution: REVERSAL passes Trigger 2 and matches neither
--    (b) nor (c). Binding MANUAL_JOURNAL while REVERSAL stays exempt would
--    make the same end state reachable through one correction instrument
--    and refused through the other — which does not prevent the state, it
--    teaches people to reach for a reversal to get around a rule. An
--    inconsistent rule is worse than either consistent answer.
--
-- 3. IT WOULD BLOCK THE CORRECTION THE ENDPOINT EXISTS FOR. The canonical
--    use of a manual entry is fixing a misposting. If ৳50,000 was wrongly
--    credited to an owner's Profit Share and withdrawals have happened
--    since, the correction has to debit it back THROUGH zero. A floor there
--    leaves the books knowingly wrong with no in-product way to fix them.
--
-- ── The alternative that was considered and NOT chosen ─────────────────
--
-- Preserved because a future reader deserves to know the question was a
-- real one, and because reversing the ruling should be a deliberate act
-- rather than a rediscovery.
--
-- "An accountant can drive an owner's equity negative and nothing objects"
-- is an uncomfortable sentence in a ledger whose selling point is that it
-- refuses impossible states. Anyone who weighs that above the three points
-- above would change this: add `OR entry_type = 'MANUAL_JOURNAL'` to each
-- of the two equity-floor branches of `enforce_two_check_rule` — one line
-- in the PROFIT_SHARE branch, one in the CAPITAL branch — plus the matching
-- tests. Note that reason 2 would then also argue for revisiting REVERSAL,
-- or the inconsistency simply moves rather than closing.
--
-- A second variant was also put forward and NOT chosen: a
-- `no-negative-owner-equity` check in the Ledger Verification Engine, which
-- would surface the state nightly as a REPORT rather than a refusal. The
-- product owner selected the plain "do not bind" option without it. It is
-- recorded here as considered-and-declined, NOT as pending work — nobody
-- should add a fourteenth verification check on the strength of this
-- paragraph.
--
-- ── What does apply, and is easy to over-generalise away ───────────────
--
-- "The floors do not apply to MANUAL_JOURNAL" is about (b) and (c) ONLY.
-- BR-19, the money floor, is scoped to no entry type and binds
-- MANUAL_JOURNAL exactly as it binds every other posting: a manual entry
-- cannot spend money that is not there. See (a) above; there is a test.
--
-- One control does come with the type rather than from a trigger: `reason`
-- is MANDATORY on every manual entry (step 2), so an entry that takes an
-- owner's equity negative always carries a written explanation. No other
-- posting action requires one.
--
-- enforce_two_check_rule is therefore left BYTE-FOR-BYTE UNCHANGED by this
-- migration. That is the ruling, not an omission.

-- ═══════════════════════════════════════════════════════════════════════
-- 4. Force every session to recompile the PL/pgSQL trigger functions
-- ═══════════════════════════════════════════════════════════════════════
--
-- Same hazard and same remedy as step 4 of 20260817130000. PL/pgSQL
-- compiles a function once per session and caches it against the types it
-- referenced. `enforce_equity_change_rule` above changed shape (its local
-- is now TEXT), and `ALTER TYPE ... ADD VALUE` invalidates cached plans
-- that enumerate the type. A connection already holding a compiled copy
-- would keep the stale one.
--
-- `pg_get_functiondef` emits each definition EXACTLY as it now stands, so
-- no body is copied into this file where it could drift from triggers.sql.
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

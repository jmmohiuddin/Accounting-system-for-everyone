-- N-FOS — Ledger Integrity Triggers
--
-- ┌───────────────────────────────────────────────────────────────────────┐
-- │ STATUS: APPLIED. This file is REFERENCE, not a pending change.        │
-- └───────────────────────────────────────────────────────────────────────┘
--
-- This header previously read "STAGED SQL, NOT YET APPLIED", describing
-- itself as design work waiting to be pasted into a migration. That claim
-- was stale, and because every integrity guarantee in this system is
-- described as database-enforced, a reader could not tell whether ANY of
-- them were actually in force. It was raised as audit finding AUD-02 and
-- required by TR-DB-02 to be settled before anything further depended on
-- trigger enforcement.
--
-- Settled by direct query against the live database on 2026-08-17:
--
--   SELECT t.tgname, c.relname, t.tgdeferrable, t.tginitdeferred, t.tgenabled
--     FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
--    WHERE NOT t.tgisinternal;
--
-- All ten trigger objects (Triggers 1–9; Trigger 5 is two objects, one per
-- table) are present and enabled, with `tgdeferrable`/`tginitdeferred` true
-- on exactly Triggers 1 and 4, and all eight ERRCODEs P0001–P0008 are raised
-- by applied migrations. They live in:
--
--   20260717200419_phase_1a_core_ledger    Triggers 1–6
--   20260720124815_audit_trail_hash_chain  Trigger 7
--   20260723020303_client_due_engine       Trigger 8
--   20260723042248_vendor_due_engine       Trigger 9
--
-- The applied migrations are the authority. This file is kept rather than
-- deleted because roughly a dozen sites across the schema, services, tests
-- and docs cite it as the canonical explanation of WHY each trigger is
-- shaped as it is, and that reasoning exists nowhere else. Any change to a
-- trigger must be made as a new migration; editing this file changes
-- nothing at runtime.
--
-- One behaviour discovered while verifying the above, which matters to
-- anyone reading the two DEFERRED triggers here: Prisma does not throw when
-- a deferred constraint trigger rejects at COMMIT — it logs
-- "transaction failed to commit" and resolves normally, so the caller is
-- told the write succeeded while nothing was written. Every Unit of Work
-- therefore forces the check inside the transaction; see
-- src/repositories/shared/serializable-write.ts.
--
-- Prisma's schema.prisma cannot author triggers (Development Specification
-- §2.2) — this file is authored by hand, reviewed here, then pasted into
-- the migration.
--
-- NUMBERING (Development Specification, 2026-07-16 — execution-order
-- numbering, chosen for maintainability, deliberately DIFFERENT from
-- Architecture's own prose numbering in §7.2/§31; see the Development
-- Specification's trigger mapping table for the full explanation):
--   Trigger 1 — Journal Balance        (Architecture calls this "BR-01",
--                                        unnumbered in §31's prose)
--   Trigger 2 — Equity Change Rule      (Architecture's own "Trigger 1")
--   Trigger 3 — Two-Check Rule          (Architecture's own "Trigger 2")
--   Trigger 4 — Atomic Reversal         (Architecture's own "Trigger 3")
--   Trigger 5 — Immutability            (BR-02 — new, 2026-07-16)
--   Trigger 6 — Reference Number Assignment (new, 2026-07-16)
--   Trigger 7 — Audit Event Immutability (AT-02 — new, 2026-07-20, added
--                                        for the Audit Trail Hash Chain
--                                        module, not part of the original
--                                        Phase 1A set above)
--   Trigger 8 — Invoice Number Assignment (BR-05 — new, 2026-07-23, added
--                                        for Client Due; same exact
--                                        pattern as Trigger 6, its own
--                                        independent counter so invoice
--                                        numbering never shares sequence
--                                        state with journal entries)
--   Trigger 9 — Bill Number Assignment (founder decision 2026-07-23, added
--                                        for Vendor Due; identical pattern
--                                        to Trigger 8, its own independent
--                                        counter — distinct from the
--                                        vendor's own external reference
--                                        number, which is plain founder-
--                                        supplied text, never trigger-
--                                        assigned)
-- Triggers 1 and 5 are not optional extras — journal balance and
-- immutability enforcement are pre-existing Architecture promises (§31
-- Integrity Mechanics: "journal balance enforced at commit," "posted rows
-- immutable at the trigger level") that simply had no trigger implemented
-- for them until now. Triggers 5 and 6 implement the founder's five
-- implementation rules dated 2026-07-16 (immutability enforcement and
-- sequential reference numbers).
--
-- Concurrency note: none of these triggers take explicit row locks (except
-- Trigger 6's counter-row UPDATE, which is a deliberate, safe contention
-- point, not a race condition — see that trigger's own note). The other
-- five's correctness under concurrent access depends entirely on the
-- calling transaction using SERIALIZABLE isolation (Development
-- Specification §2.2) — Postgres's Serializable Snapshot Isolation detects
-- the write conflict and aborts one transaction automatically; that is a
-- stronger, more general guarantee than hand-rolled row locking would
-- provide.
--
-- Testing note: per the Development Specification's trigger test rule,
-- each of these six gets its own dedicated test file with Positive,
-- Negative, Boundary, and (where applicable — Trigger 3's money/equity
-- floors, Trigger 6's concurrent-insert numbering) Concurrency test groups.
-- Never two triggers verified in one test.

-- ═══════════════════════════════════════════════════════════════════════
-- TRIGGER 1 — Journal Balance (BR-01, Architecture §31)
-- Every journal entry's lines must sum to zero net (debits == credits).
-- Deferred to commit time because a multi-line entry is necessarily
-- "unbalanced" while its lines are still being inserted one at a time.
-- ═══════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION enforce_journal_balance()
RETURNS TRIGGER AS $$
DECLARE
  total_debit  NUMERIC(18,2);
  total_credit NUMERIC(18,2);
BEGIN
  SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0)
    INTO total_debit, total_credit
    FROM journal_lines
    WHERE journal_entry_id = NEW.id;

  IF total_debit <> total_credit THEN
    RAISE EXCEPTION 'BR-01 violation: journal entry % is not balanced (debits % != credits %)',
      NEW.id, total_debit, total_credit
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_1_journal_balance
  AFTER INSERT ON journal_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION enforce_journal_balance();

-- ═══════════════════════════════════════════════════════════════════════
-- TRIGGER 2 — Equity Change Rule (Architecture's "Trigger 1" — §7.1, §7.2,
-- BR-24)
-- A line may only touch an EQUITY account if its parent entry is one of
-- the permitted types. OPENING_BALANCE and REVERSAL are included because
-- (a) OPENING_BALANCE may seed 3300 Retained Earnings at setup time, and
-- (b) REVERSAL must be able to undo a prior equity-touching entry.
--
-- The list is SEVEN types. MANUAL_JOURNAL (20260817150000) is the newest
-- member: the hand-written multi-line entry (FR-40) may legitimately
-- reclassify between equity accounts, and it is admitted on the same
-- grounds as FORMAL_EQUITY_ADJUSTMENT — a deliberate, reasoned movement,
-- whose service makes `reason` mandatory. That migration also records the
-- decision NOT to extend Trigger 3's WD-02/BR-25 equity floors to it, and
-- the alternative reading, in full; read it before changing either.
--
-- The six that preceded it were not the original eight: PROFIT_ALLOCATION and
-- LOSS_ALLOCATION were removed when the 50/50 profit sweep was retired
-- (PRD §11.6 supersedes the old fixed two-founder rule). They were on the
-- list for one reason — they were the types that sweep posted — and with
-- it gone nothing writes either. Leaving them would have left a door into
-- the per-founder equity accounts that only the retired engine ever walked
-- through, which is exactly how a period's profit could reach equity
-- twice.
--
-- This rule became materially more load-bearing when account 3900 (P&L
-- Summary) was retyped from OTHER to EQUITY: the closing entries now pass
-- through here, and they are admitted only because they post as
-- FORMAL_EQUITY_ADJUSTMENT. Income Summary is an EQUITY account whose only
-- legitimate writer is the close, and this list is what makes that true.
-- ═══════════════════════════════════════════════════════════════════════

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

CREATE TRIGGER trg_2_equity_change_rule
  AFTER INSERT ON journal_lines
  FOR EACH ROW
  EXECUTE FUNCTION enforce_equity_change_rule();

-- ═══════════════════════════════════════════════════════════════════════
-- TRIGGER 3 — The Two-Check Rule (Architecture's "Trigger 2" — §7.6,
-- BR-19, BR-25)
-- (a) No Money Location may ever go negative — applies to every entry
--     type uniformly.
-- (b) A Profit Withdrawal may never take Profit Share below zero.
-- (c) A Capital Return is capped at the founder's combined net position,
--     not their Capital Balance alone (BR-25's worked example).
-- Loss Allocation is deliberately EXEMPT from any equity floor — it must
-- be able to take Profit Share negative; that is the accurate reflection
-- of accumulated losses, not an error condition.
-- ═══════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION enforce_two_check_rule()
RETURNS TRIGGER AS $$
DECLARE
  entry_type               "JournalEntryType";
  acct_type                 "AccountType";
  acct_equity_subtype       "EquitySubtype";
  acct_founder_id           UUID;
  money_balance             NUMERIC(18,2);
  profit_share_balance      NUMERIC(18,2);
  profit_share_account_id   UUID;
  capital_balance_before    NUMERIC(18,2);
  available_capital_return  NUMERIC(18,2);
BEGIN
  SELECT je.entry_type INTO entry_type
    FROM journal_entries je WHERE je.id = NEW.journal_entry_id;

  -- (a) Money Location floor — every entry type, uniformly.
  IF NEW.money_account_id IS NOT NULL THEN
    SELECT COALESCE(SUM(debit) - SUM(credit), 0) INTO money_balance
      FROM journal_lines WHERE money_account_id = NEW.money_account_id;

    IF money_balance < 0 THEN
      RAISE EXCEPTION 'BR-19 violation: money location % would go negative (balance %)',
        NEW.money_account_id, money_balance
        USING ERRCODE = 'P0003';
    END IF;
  END IF;

  -- (b) and (c) — equity floors, entry-type-specific.
  SELECT type, equity_subtype, founder_id
    INTO acct_type, acct_equity_subtype, acct_founder_id
    FROM accounts WHERE id = NEW.account_id;

  IF acct_type = 'EQUITY' AND acct_equity_subtype = 'PROFIT_SHARE'
     AND entry_type = 'PROFIT_WITHDRAWAL' THEN
    SELECT COALESCE(SUM(credit) - SUM(debit), 0) INTO profit_share_balance
      FROM journal_lines WHERE account_id = NEW.account_id;

    IF profit_share_balance < 0 THEN
      RAISE EXCEPTION 'WD-02 violation: Profit Withdrawal would take Profit Share account % negative (balance %)',
        NEW.account_id, profit_share_balance
        USING ERRCODE = 'P0004';
    END IF;
  END IF;

  IF acct_type = 'EQUITY' AND acct_equity_subtype = 'CAPITAL'
     AND entry_type = 'CAPITAL_RETURN' THEN
    -- Balance excluding the row just inserted = the "before" state.
    SELECT COALESCE(SUM(credit) - SUM(debit), 0) INTO capital_balance_before
      FROM journal_lines WHERE account_id = NEW.account_id AND id <> NEW.id;

    SELECT id INTO profit_share_account_id
      FROM accounts WHERE founder_id = acct_founder_id AND equity_subtype = 'PROFIT_SHARE';

    SELECT COALESCE(SUM(credit) - SUM(debit), 0) INTO profit_share_balance
      FROM journal_lines WHERE account_id = profit_share_account_id;

    available_capital_return := GREATEST(0, capital_balance_before + LEAST(0, profit_share_balance));

    IF NEW.debit > available_capital_return THEN
      RAISE EXCEPTION 'BR-25 violation: Capital Return of % exceeds available combined-position amount % (Capital % + min(0, Profit Share %))',
        NEW.debit, available_capital_return, capital_balance_before, profit_share_balance
        USING ERRCODE = 'P0005';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_3_two_check_rule
  AFTER INSERT ON journal_lines
  FOR EACH ROW
  EXECUTE FUNCTION enforce_two_check_rule();

-- ═══════════════════════════════════════════════════════════════════════
-- TRIGGER 4 — Atomic Reversal (Architecture's "Trigger 3" — §7.2, BR-26)
-- Reversing an entry that triggered a Profit/Loss Allocation must, in the
-- same transaction, also reverse that allocation entry. Deferred so the
-- service layer can insert both reversal rows in either order within one
-- transaction.
-- ═══════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION enforce_atomic_reversal()
RETURNS TRIGGER AS $$
DECLARE
  linked_allocation_id UUID;
  allocation_reversed  BOOLEAN;
BEGIN
  IF NEW.entry_type = 'REVERSAL' AND NEW.reversal_of_entry_id IS NOT NULL THEN
    SELECT id INTO linked_allocation_id
      FROM journal_entries WHERE source_entry_id = NEW.reversal_of_entry_id;

    IF linked_allocation_id IS NOT NULL THEN
      SELECT EXISTS(
        SELECT 1 FROM journal_entries WHERE reversal_of_entry_id = linked_allocation_id
      ) INTO allocation_reversed;

      IF NOT allocation_reversed THEN
        RAISE EXCEPTION 'BR-26 violation: reversing entry % also requires reversing its linked allocation entry % in the same transaction',
          NEW.reversal_of_entry_id, linked_allocation_id
          USING ERRCODE = 'P0006';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_4_atomic_reversal
  AFTER INSERT ON journal_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION enforce_atomic_reversal();

-- ═══════════════════════════════════════════════════════════════════════
-- TRIGGER 5 — Immutability (BR-02, implementation rule 4, 2026-07-16)
-- No UPDATE or DELETE is ever allowed on journal_entries or journal_lines
-- once a row exists — corrections are always a new REVERSAL entry
-- (Triggers 1, 2, and 4 already govern how a reversal must be shaped;
-- this trigger is what makes "immutable" a database guarantee rather than
-- an application convention someone could bypass with a stray UPDATE
-- statement, a manual SQL fix, or a bug in a future service).
-- Unconditional: there is no entry_type or role check here on purpose —
-- immutability has no exceptions, including for the founders themselves.
-- ═══════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION prevent_journal_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'BR-02 violation: % is immutable once posted -- % is never allowed on row % (%); corrections must be a new REVERSAL entry',
    TG_TABLE_NAME, TG_OP, OLD.id, TG_TABLE_NAME
    USING ERRCODE = 'P0007';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_5_immutable_journal_entries
  BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW
  EXECUTE FUNCTION prevent_journal_mutation();

CREATE TRIGGER trg_5_immutable_journal_lines
  BEFORE UPDATE OR DELETE ON journal_lines
  FOR EACH ROW
  EXECUTE FUNCTION prevent_journal_mutation();

-- ═══════════════════════════════════════════════════════════════════════
-- TRIGGER 6 — Reference Number Assignment (implementation rule 5,
-- 2026-07-16)
-- Assigns JE-{year}-{6-digit sequence} (e.g. JE-2026-000001) before every
-- journal_entries INSERT. The UUID primary key never changes; this is the
-- human-readable identifier for founders, reports, exports, audit trails,
-- and printed documents.
--
-- Year is derived from NOW() (the transaction's own clock, always UTC-
-- normalized here) rather than the entry's business-effective `entry_date`,
-- because entry_date may be backdated within an open period — using it
-- would let a backdated entry claim a lower reference number than entries
-- already posted, breaking monotonicity. The reference number reflects
-- posting order, always.
--
-- Gap-free by construction: reference_number_counters is a plain table,
-- not a Postgres SEQUENCE object. A real SEQUENCE's nextval() is
-- deliberately NOT transactional (that's what makes it fast and
-- lock-free), so a value it hands out is never given back if the
-- transaction that consumed it rolls back -- an accepted, permanent gap.
-- This counter's UPDATE lives inside the exact same transaction as the
-- journal_entries INSERT it numbers, so if that transaction rolls back
-- (say, Trigger 1-4 rejects the entry), the counter increment rolls back
-- with it. Two concurrent inserts contend for the same counter row and one
-- simply waits (or retries, under SERIALIZABLE) for the other to finish —
-- this is the one deliberate, accepted contention point in the whole
-- trigger set, not a bug.
-- ═══════════════════════════════════════════════════════════════════════

-- reference_number_counters is already created by Prisma's own migration
-- (the ReferenceNumberCounter model in schema.prisma) before this trigger
-- SQL is pasted in — no CREATE TABLE needed here.

CREATE OR REPLACE FUNCTION assign_journal_reference_number()
RETURNS TRIGGER AS $$
DECLARE
  ref_year INTEGER;
  next_seq INTEGER;
BEGIN
  ref_year := EXTRACT(YEAR FROM (NOW() AT TIME ZONE 'UTC'));

  INSERT INTO reference_number_counters (year, last_sequence)
    VALUES (ref_year, 1)
    ON CONFLICT (year) DO UPDATE
      SET last_sequence = reference_number_counters.last_sequence + 1
    RETURNING last_sequence INTO next_seq;

  NEW.reference_number := 'JE-' || ref_year::text || '-' || LPAD(next_seq::text, 6, '0');

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_6_reference_number
  BEFORE INSERT ON journal_entries
  FOR EACH ROW
  EXECUTE FUNCTION assign_journal_reference_number();

-- ═══════════════════════════════════════════════════════════════════════
-- TRIGGER 7 — Audit Event Immutability (Architecture §22 AT-02, founder
-- decision 2026-07-20)
-- Same exact pattern as Trigger 5 (BR-02): no UPDATE or DELETE is ever
-- allowed on audit_events once a row exists. This is what makes the hash
-- chain's tamper-EVIDENCE actually mean something at the database layer,
-- not just as an application convention — without it, a row could be
-- edited in place (payload AND hash AND prev_hash all rewritten
-- consistently for that one row) via any direct SQL access, which a
-- verification pass computing hashes from that same tampered data could
-- never detect on its own. The trigger doesn't defeat that specific
-- attack by itself either (a superuser who can disable triggers can
-- still bypass this) — it raises the bar from "any stray UPDATE
-- statement" to "deliberately disabling trigger enforcement first," and
-- combined with the hash CHAIN (rewriting row N without also rewriting
-- every hash from N+1 to the tip breaks verification), that is the
-- intended, honest tamper-evidence guarantee: detection, not prevention.
-- Unconditional, no exceptions, including for the founders themselves —
-- same reasoning as Trigger 5.
-- ═══════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION prevent_audit_event_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'AT-02 violation: audit_events is immutable once posted -- % is never allowed on row % (%); the audit trail may only ever grow',
    TG_OP, OLD.id, TG_TABLE_NAME
    USING ERRCODE = 'P0008';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_7_immutable_audit_events
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_event_mutation();

-- ═══════════════════════════════════════════════════════════════════════
-- TRIGGER 8 — Invoice Number Assignment (Architecture BR-05, founder
-- decision 2026-07-23)
-- Identical shape to Trigger 6 (Reference Number Assignment): a plain
-- counter table (invoice_number_counters), not a Postgres SEQUENCE
-- object, updated inside the SAME transaction as the invoice INSERT so
-- numbering stays gap-free even under concurrent inserts and an aborted
-- transaction never consumes a number. Deliberately its own counter,
-- independent of reference_number_counters -- journal entries and
-- invoices are numbered on entirely separate scales (JE-YYYY-NNNNNN vs
-- INV-YYYY-NNNNNN); sharing one counter would make each series leak the
-- other's volume.
-- ═══════════════════════════════════════════════════════════════════════

-- invoice_number_counters is already created by Prisma's own migration
-- (the InvoiceNumberCounter model in schema.prisma) before this trigger
-- SQL is pasted in -- no CREATE TABLE needed here.

CREATE OR REPLACE FUNCTION assign_invoice_number()
RETURNS TRIGGER AS $$
DECLARE
  inv_year INT;
  next_seq INT;
BEGIN
  inv_year := EXTRACT(YEAR FROM (NOW() AT TIME ZONE 'UTC'));

  INSERT INTO invoice_number_counters (year, last_sequence)
    VALUES (inv_year, 1)
    ON CONFLICT (year) DO UPDATE
      SET last_sequence = invoice_number_counters.last_sequence + 1
    RETURNING last_sequence INTO next_seq;

  NEW.invoice_number := 'INV-' || inv_year::text || '-' || LPAD(next_seq::text, 6, '0');

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_8_invoice_number
  BEFORE INSERT ON invoices
  FOR EACH ROW
  EXECUTE FUNCTION assign_invoice_number();

-- ═══════════════════════════════════════════════════════════════════════
-- TRIGGER 9 — Bill Number Assignment (founder decision 2026-07-23, Vendor
-- Due, Architecture §14.2)
-- Identical shape to Trigger 8 (Invoice Number Assignment): a plain
-- counter table (bill_number_counters), not a Postgres SEQUENCE object,
-- updated inside the SAME transaction as the bill INSERT so numbering
-- stays gap-free even under concurrent inserts. Its own independent
-- counter -- journal entries, invoices, and bills are numbered on three
-- entirely separate scales (JE-YYYY-NNNNNN, INV-YYYY-NNNNNN,
-- BILL-YYYY-NNNNNN); sharing any one counter would leak that series'
-- volume into the others. This is distinct from bills.vendor_reference_
-- number, which is plain founder-supplied text (the vendor's own
-- invoice number) and is never touched by this trigger.
-- ═══════════════════════════════════════════════════════════════════════

-- bill_number_counters is already created by Prisma's own migration
-- (the BillNumberCounter model in schema.prisma) before this trigger
-- SQL is pasted in -- no CREATE TABLE needed here.

CREATE OR REPLACE FUNCTION assign_bill_number()
RETURNS TRIGGER AS $$
DECLARE
  bill_year INT;
  next_seq INT;
BEGIN
  bill_year := EXTRACT(YEAR FROM (NOW() AT TIME ZONE 'UTC'));

  INSERT INTO bill_number_counters (year, last_sequence)
    VALUES (bill_year, 1)
    ON CONFLICT (year) DO UPDATE
      SET last_sequence = bill_number_counters.last_sequence + 1
    RETURNING last_sequence INTO next_seq;

  NEW.bill_number := 'BILL-' || bill_year::text || '-' || LPAD(next_seq::text, 6, '0');

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_9_bill_number
  BEFORE INSERT ON bills
  FOR EACH ROW
  EXECUTE FUNCTION assign_bill_number();

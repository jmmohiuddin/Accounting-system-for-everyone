-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE', 'OTHER');

-- CreateEnum
CREATE TYPE "EquitySubtype" AS ENUM ('CAPITAL', 'PROFIT_SHARE');

-- CreateEnum
CREATE TYPE "MoneyAccountType" AS ENUM ('BANK', 'WALLET', 'CASH');

-- CreateEnum
CREATE TYPE "FiscalPeriodStatus" AS ENUM ('OPEN', 'LOCKED');

-- CreateEnum
CREATE TYPE "JournalEntryType" AS ENUM ('REVENUE', 'EXPENSE', 'CAPITAL_CONTRIBUTION', 'CAPITAL_RETURN', 'PROFIT_ALLOCATION', 'LOSS_ALLOCATION', 'PROFIT_WITHDRAWAL', 'FORMAL_EQUITY_ADJUSTMENT', 'TRANSFER', 'ASSET_CONVERSION', 'FOUNDER_LOAN', 'FOUNDER_LOAN_REPAYMENT', 'OPENING_BALANCE', 'REVERSAL');

-- CreateTable
CREATE TABLE "health_check" (
    "id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ok',
    "checked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "health_check_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "founders" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "founders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounts" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "AccountType" NOT NULL,
    "equity_subtype" "EquitySubtype",
    "founder_id" UUID,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "money_accounts" (
    "id" UUID NOT NULL,
    "type" "MoneyAccountType" NOT NULL,
    "name" TEXT NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "money_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fiscal_periods" (
    "id" UUID NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "status" "FiscalPeriodStatus" NOT NULL DEFAULT 'OPEN',
    "locked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fiscal_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policies" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "policies_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "reference_number_counters" (
    "year" INTEGER NOT NULL,
    "last_sequence" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "reference_number_counters_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "journal_entries" (
    "id" UUID NOT NULL,
    "entry_type" "JournalEntryType" NOT NULL,
    "reference_number" TEXT NOT NULL DEFAULT '',
    "entry_date" DATE NOT NULL,
    "server_created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_founder_id" UUID NOT NULL,
    "reason" TEXT,
    "reversal_of_entry_id" UUID,
    "source_entry_id" UUID,

    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_lines" (
    "id" UUID NOT NULL,
    "journal_entry_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "money_account_id" UUID,
    "founder_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journal_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "founders_name_key" ON "founders"("name");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_code_key" ON "accounts"("code");

-- CreateIndex
CREATE UNIQUE INDEX "fiscal_periods_period_start_period_end_key" ON "fiscal_periods"("period_start", "period_end");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_reference_number_key" ON "journal_entries"("reference_number");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_reversal_of_entry_id_key" ON "journal_entries"("reversal_of_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_source_entry_id_key" ON "journal_entries"("source_entry_id");

-- CreateIndex
CREATE INDEX "journal_lines_account_id_idx" ON "journal_lines"("account_id");

-- CreateIndex
CREATE INDEX "journal_lines_money_account_id_idx" ON "journal_lines"("money_account_id");

-- CreateIndex
CREATE INDEX "journal_lines_founder_id_idx" ON "journal_lines"("founder_id");

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_founder_id_fkey" FOREIGN KEY ("founder_id") REFERENCES "founders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_created_by_founder_id_fkey" FOREIGN KEY ("created_by_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_reversal_of_entry_id_fkey" FOREIGN KEY ("reversal_of_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_source_entry_id_fkey" FOREIGN KEY ("source_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_money_account_id_fkey" FOREIGN KEY ("money_account_id") REFERENCES "money_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_founder_id_fkey" FOREIGN KEY ("founder_id") REFERENCES "founders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ═══════════════════════════════════════════════════════════════════════
-- N-FOS — Ledger Integrity Triggers (apps/api/prisma/triggers.sql, merged
-- into this migration per the Migration Review Rule — Generated, Reviewed,
-- Approved, Applied). Six triggers, numbered by execution order (see that
-- file's own header for the full mapping against the Architecture's own
-- §7.2/§31 prose numbering).
-- ═══════════════════════════════════════════════════════════════════════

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
-- ═══════════════════════════════════════════════════════════════════════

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
-- because entry_date may be backdated within an open period -- using it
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
-- simply waits (or retries, under SERIALIZABLE) for the other to finish --
-- this is the one deliberate, accepted contention point in the whole
-- trigger set, not a bug.
-- ═══════════════════════════════════════════════════════════════════════

-- reference_number_counters is already created above by Prisma's own
-- migration (the ReferenceNumberCounter model in schema.prisma) -- no
-- CREATE TABLE needed here.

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

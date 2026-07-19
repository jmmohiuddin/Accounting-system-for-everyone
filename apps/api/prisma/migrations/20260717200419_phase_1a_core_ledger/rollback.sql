-- ═══════════════════════════════════════════════════════════════════════
-- ROLLBACK for 20260717200419_phase_1a_core_ledger
--
-- Hand-written, per the Development Specification's Rollback Test
-- Requirement ("Prisma does not auto-generate down-migrations, so each
-- migration that isn't purely additive... ships with a hand-written
-- rollback script alongside it"). This migration is explicitly named in
-- that rule as the motivating example ("as in Phase 1A's first migration —
-- new triggers").
--
-- Reverses every object migration.sql created, in exact reverse dependency
-- order: 7 trigger objects, then their 6 backing functions, then the 9
-- tables (children before parents — foreign keys never need an explicit
-- DROP CONSTRAINT here because dropping the table drops its constraints
-- with it), then the 5 enum types.
--
-- Verified end-to-end (apply -> rollback -> reapply, against a disposable
-- scratch database, never the real one) by
-- `npm run verify:rollback` (apps/api/src/cli/verify-rollback.ts).
-- ═══════════════════════════════════════════════════════════════════════

-- Triggers (must drop before the functions they call)
DROP TRIGGER IF EXISTS trg_6_reference_number ON journal_entries;
DROP TRIGGER IF EXISTS trg_5_immutable_journal_lines ON journal_lines;
DROP TRIGGER IF EXISTS trg_5_immutable_journal_entries ON journal_entries;
DROP TRIGGER IF EXISTS trg_4_atomic_reversal ON journal_entries;
DROP TRIGGER IF EXISTS trg_3_two_check_rule ON journal_lines;
DROP TRIGGER IF EXISTS trg_2_equity_change_rule ON journal_lines;
DROP TRIGGER IF EXISTS trg_1_journal_balance ON journal_entries;

-- Trigger functions
DROP FUNCTION IF EXISTS assign_journal_reference_number();
DROP FUNCTION IF EXISTS prevent_journal_mutation();
DROP FUNCTION IF EXISTS enforce_atomic_reversal();
DROP FUNCTION IF EXISTS enforce_two_check_rule();
DROP FUNCTION IF EXISTS enforce_equity_change_rule();
DROP FUNCTION IF EXISTS enforce_journal_balance();

-- Tables, in reverse dependency order (children before parents)
DROP TABLE IF EXISTS journal_lines;
DROP TABLE IF EXISTS journal_entries;
DROP TABLE IF EXISTS reference_number_counters;
DROP TABLE IF EXISTS policies;
DROP TABLE IF EXISTS fiscal_periods;
DROP TABLE IF EXISTS money_accounts;
DROP TABLE IF EXISTS accounts;
DROP TABLE IF EXISTS founders;
DROP TABLE IF EXISTS health_check;

-- Enum types
DROP TYPE IF EXISTS "JournalEntryType";
DROP TYPE IF EXISTS "FiscalPeriodStatus";
DROP TYPE IF EXISTS "MoneyAccountType";
DROP TYPE IF EXISTS "EquitySubtype";
DROP TYPE IF EXISTS "AccountType";

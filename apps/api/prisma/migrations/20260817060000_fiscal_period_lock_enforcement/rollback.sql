-- Rollback for 20260817060000_fiscal_period_lock_enforcement
-- Drop the trigger before its function; drop the two added columns and the
-- index. The two enum VALUES added to "FiscalPeriodStatus" are deliberately
-- NOT removed: PostgreSQL provides no `ALTER TYPE ... DROP VALUE`, and the
-- only way to remove one is to rebuild the type and every column using it.
-- Leaving two unused labels on an enum is inert; rebuilding a type that a
-- live table depends on, purely to tidy a rollback, is not. Stated here
-- rather than left for a reader to discover.

DROP TRIGGER IF EXISTS "trg_10_fiscal_period_lock" ON "journal_entries";

DROP FUNCTION IF EXISTS enforce_fiscal_period_lock();

DROP INDEX IF EXISTS "fiscal_periods_period_start_period_end_idx";

ALTER TABLE "journal_entries"
  DROP COLUMN IF EXISTS "is_adjusting",
  DROP COLUMN IF EXISTS "is_closing";

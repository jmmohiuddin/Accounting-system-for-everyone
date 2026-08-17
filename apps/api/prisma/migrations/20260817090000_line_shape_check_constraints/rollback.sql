-- Rollback for 20260817090000_line_shape_check_constraints
-- Constraints only — no table, column, type or row is touched, so dropping
-- them restores the previous shape exactly. Note what this rollback RESTORES:
-- a database that accepts a negative debit and a line with a value on both
-- sides. That is the pre-migration state, and it is the reason the migration
-- exists.

ALTER TABLE "payment_allocations" DROP CONSTRAINT IF EXISTS "payment_allocations_amount_positive";
ALTER TABLE "receipt_allocations" DROP CONSTRAINT IF EXISTS "receipt_allocations_amount_positive";
ALTER TABLE "loans" DROP CONSTRAINT IF EXISTS "loans_principal_and_term_positive";
ALTER TABLE "deferred_revenue_items" DROP CONSTRAINT IF EXISTS "deferred_revenue_items_period_count_positive";
ALTER TABLE "prepaid_items" DROP CONSTRAINT IF EXISTS "prepaid_items_period_count_positive";
ALTER TABLE "fiscal_periods" DROP CONSTRAINT IF EXISTS "fiscal_periods_end_not_before_start";
ALTER TABLE "journal_lines" DROP CONSTRAINT IF EXISTS "journal_lines_exactly_one_side";
ALTER TABLE "journal_lines" DROP CONSTRAINT IF EXISTS "journal_lines_amounts_non_negative";

-- Rollback for 20260809190816_budgets
-- Purely additive migration (1 new table, no new enum, no changes to any
-- existing table) -- a single DROP TABLE is sufficient.

DROP TABLE IF EXISTS "budgets";

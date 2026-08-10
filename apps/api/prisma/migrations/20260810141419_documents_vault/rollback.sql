-- Rollback for 20260810141419_documents_vault
-- Purely additive migration (1 new table, no new enum, no changes to any
-- existing table) -- a single DROP TABLE is sufficient.

DROP TABLE IF EXISTS "documents";

-- Rollback for 20260817051354_add_journal_performance_indexes
-- Purely additive (3 new indexes, no new table, no new column, no new
-- enum, no data transformation) -- dropping the three indexes returns
-- journal_entries and journal_lines to exactly the shape they had
-- before, and no query depends on an index for correctness, only for
-- speed. Names are Prisma's own <table>_<column>_idx form, copied
-- verbatim from migration.sql. Dropped in reverse creation order,
-- matching every prior rollback script's precedent.

DROP INDEX IF EXISTS "journal_lines_journal_entry_id_idx";

DROP INDEX IF EXISTS "journal_entries_entry_type_idx";

DROP INDEX IF EXISTS "journal_entries_entry_date_idx";

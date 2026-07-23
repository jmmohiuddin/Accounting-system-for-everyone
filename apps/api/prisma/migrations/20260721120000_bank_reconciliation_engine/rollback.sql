-- ═══════════════════════════════════════════════════════════════════════
-- ROLLBACK for 20260721120000_bank_reconciliation_engine
--
-- Purely additive (3 new enums, 4 new tables, their indexes and FKs — no
-- DROP, no data transformation, no change to any existing table or
-- trigger). Provided anyway, matching every prior migration's precedent,
-- so the full apply -> rollback -> reapply drill (verify-rollback.ts)
-- keeps exercising every migration end to end.
--
-- Drop order respects FK dependencies: reconciliation_reports and
-- reconciliation_matches (both reference statement_imports/
-- statement_lines) before statement_lines, before statement_imports.
-- Enums drop last, after nothing references them.
-- ═══════════════════════════════════════════════════════════════════════

DROP TABLE IF EXISTS reconciliation_reports;
DROP TABLE IF EXISTS reconciliation_matches;
DROP TABLE IF EXISTS statement_lines;
DROP TABLE IF EXISTS statement_imports;

DROP TYPE IF EXISTS "ReconciliationResolution";
DROP TYPE IF EXISTS "ReconciliationMatchType";
DROP TYPE IF EXISTS "ReconciliationStatus";

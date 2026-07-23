-- ═══════════════════════════════════════════════════════════════════════
-- ROLLBACK for 20260723020303_client_due_engine
--
-- Purely additive (5 new tables, their indexes and FKs, 1 new trigger
-- function + trigger -- no DROP, no data transformation, no change to any
-- existing table). Provided anyway, matching every prior migration's
-- precedent, so the full apply -> rollback -> reapply drill
-- (verify-rollback.ts) keeps exercising every migration end to end.
--
-- Trigger + function must drop before the table it's attached to (DROP
-- TABLE would cascade the trigger anyway, but dropping the function
-- explicitly avoids leaving an orphaned function behind). Table drop
-- order respects FK dependencies: receipts and invoice_lines (both
-- reference invoices) before invoices, before clients; invoice_number_
-- counters has no FK to anything and can drop any time.
-- ═══════════════════════════════════════════════════════════════════════

DROP TRIGGER IF EXISTS trg_8_invoice_number ON invoices;
DROP FUNCTION IF EXISTS assign_invoice_number();

DROP TABLE IF EXISTS receipts;
DROP TABLE IF EXISTS invoice_lines;
DROP TABLE IF EXISTS invoices;
DROP TABLE IF EXISTS clients;
DROP TABLE IF EXISTS invoice_number_counters;

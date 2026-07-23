-- ═══════════════════════════════════════════════════════════════════════
-- ROLLBACK for 20260723042248_vendor_due_engine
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
-- order respects FK dependencies: payments and bill_lines (both
-- reference bills) before bills, before vendors; bill_number_counters
-- has no FK to anything and can drop any time.
-- ═══════════════════════════════════════════════════════════════════════

DROP TRIGGER IF EXISTS trg_9_bill_number ON bills;
DROP FUNCTION IF EXISTS assign_bill_number();

DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS bill_lines;
DROP TABLE IF EXISTS bills;
DROP TABLE IF EXISTS vendors;
DROP TABLE IF EXISTS bill_number_counters;

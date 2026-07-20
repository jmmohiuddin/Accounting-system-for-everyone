-- ═══════════════════════════════════════════════════════════════════════
-- ROLLBACK for 20260720124815_audit_trail_hash_chain
--
-- Purely additive (1x CREATE TABLE, 4 indexes, 1 new trigger function +
-- trigger -- no DROP, no data transformation, no change to any existing
-- table). Provided anyway, matching every prior migration's precedent, so
-- the full apply -> rollback -> reapply drill (verify-rollback.ts) keeps
-- exercising every migration end to end.
--
-- Trigger + function must drop before the table (the trigger is attached
-- to it); DROP TABLE would cascade the trigger anyway, but dropping the
-- function explicitly avoids leaving an orphaned function behind.
-- ═══════════════════════════════════════════════════════════════════════

DROP TRIGGER IF EXISTS trg_7_immutable_audit_events ON audit_events;
DROP FUNCTION IF EXISTS prevent_audit_event_mutation();
DROP TABLE IF EXISTS audit_events;

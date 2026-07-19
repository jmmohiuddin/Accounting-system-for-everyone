-- ═══════════════════════════════════════════════════════════════════════
-- ROLLBACK for 20260719225149_phase2_tags
--
-- Purely additive (2x CREATE TABLE, indexes, one FK -- no DROP, no data
-- transformation, no new trigger), so a hand-written script is not
-- strictly required by the Rollback Test Requirement, but one is
-- provided anyway -- same reasoning as
-- 20260717234517_phase_1c_founder_auth's rollback.sql -- so the full
-- apply -> rollback -> reapply drill (verify-rollback.ts) keeps
-- exercising every migration, not just the two from before Tags existed.
--
-- entity_tags must drop before tags (FK: entity_tags.tag_id -> tags.id).
-- ═══════════════════════════════════════════════════════════════════════

DROP TABLE IF EXISTS entity_tags;
DROP TABLE IF EXISTS tags;

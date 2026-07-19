-- ═══════════════════════════════════════════════════════════════════════
-- ROLLBACK for 20260717234517_phase_1c_founder_auth
--
-- This migration is purely additive (ADD COLUMN nullable, CREATE TABLE,
-- CREATE INDEX, ADD FOREIGN KEY -- no DROP, no data transformation, no new
-- trigger). Per the Development Specification's Rollback Test Requirement,
-- a purely additive migration is not strictly required to ship a
-- hand-written rollback script. One is still provided here so the full
-- apply -> rollback -> reapply drill (verify-rollback.ts) can exercise
-- both migrations end-to-end, in the correct dependency order (this
-- rollback must run BEFORE 20260717200419_phase_1a_core_ledger's, since
-- refresh_tokens references founders and founders cannot be dropped while
-- that reference, or the password_hash column added here, still exist).
-- ═══════════════════════════════════════════════════════════════════════

DROP TABLE IF EXISTS refresh_tokens;
ALTER TABLE founders DROP COLUMN IF EXISTS password_hash;

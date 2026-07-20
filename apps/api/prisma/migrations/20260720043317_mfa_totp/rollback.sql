-- ═══════════════════════════════════════════════════════════════════════
-- ROLLBACK for 20260720043317_mfa_totp
--
-- Purely additive (2x ADD COLUMN, both nullable/defaulted -- no DROP, no
-- data transformation, no new trigger), same class as
-- 20260717234517_phase_1c_founder_auth's rollback.sql. Provided anyway so
-- the full apply -> rollback -> reapply drill (verify-rollback.ts) keeps
-- exercising every migration, not just the three from before this one.
-- ═══════════════════════════════════════════════════════════════════════

ALTER TABLE founders DROP COLUMN IF EXISTS mfa_secret_encrypted;
ALTER TABLE founders DROP COLUMN IF EXISTS mfa_enabled;

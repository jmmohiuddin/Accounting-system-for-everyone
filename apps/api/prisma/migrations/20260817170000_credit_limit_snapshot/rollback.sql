-- Rollback for 20260817170000_credit_limit_snapshot
--
-- Constraints before the columns they reference, then the columns.
--
-- ── What is lost, and why it is worth saying out loud ──────────────────
--
-- The SCHEMA comes back exactly. The DATA does not, and this is the one
-- rollback in this series where that is more than an inconvenience.
--
-- These three columns exist precisely BECAUSE their contents cannot be
-- re-derived: the client's limit may have been renegotiated and their
-- balance has certainly moved, so recomputing after a re-apply answers a
-- different question than the one the snapshot recorded. Rolling this back
-- and re-applying it does NOT restore the values; it produces empty
-- columns that read as "no limit was agreed" for every invoice raised while
-- the migration was live.
--
-- That is a silent misreading rather than a visible gap, which is the worst
-- kind. A rollback here should be treated as discarding evidence, and if
-- the reason for rolling back is anything other than "this migration was a
-- mistake", the values should be captured first.

-- ── 1. The constraints ───────────────────────────────────────────────

ALTER TABLE "invoices"
  DROP CONSTRAINT IF EXISTS "invoices_credit_limit_snapshot_non_negative",
  DROP CONSTRAINT IF EXISTS "invoices_credit_limit_snapshot_complete";

-- ── 2. The columns ───────────────────────────────────────────────────

ALTER TABLE "invoices"
  DROP COLUMN IF EXISTS "credit_limit_overage",
  DROP COLUMN IF EXISTS "outstanding_after_issue",
  DROP COLUMN IF EXISTS "credit_limit_at_issue";

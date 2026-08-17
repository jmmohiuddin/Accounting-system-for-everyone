-- Rollback for 20260817070000_accrual_close_and_adjustments
-- The forward migration is purely additive in shape, so the rollback is a
-- clean removal: no pre-existing column is read, written or altered by it,
-- and the only data it writes goes into rows and columns it created itself.
--
-- Two data effects DO need undoing explicitly, because they touch the
-- pre-existing `accounts` table:
--   * six seeded accounts are deleted by CODE, and only if nothing has
--     posted to them -- an account carrying journal lines is real financial
--     history and must never be removed by a rollback;
--   * the OWNER_DRAWINGS binding on the Profit Share accounts is cleared.
--
-- Order: dependent tables before their parents, columns before types.

DROP TABLE IF EXISTS "close_checklist_items" CASCADE;
DROP TABLE IF EXISTS "close_period_runs" CASCADE;
DROP TABLE IF EXISTS "loan_schedules" CASCADE;
DROP TABLE IF EXISTS "loans" CASCADE;
DROP TABLE IF EXISTS "adjustment_schedules" CASCADE;
DROP TABLE IF EXISTS "deferred_revenue_items" CASCADE;
DROP TABLE IF EXISTS "prepaid_items" CASCADE;
DROP TABLE IF EXISTS "credit_notes" CASCADE;
DROP TABLE IF EXISTS "payment_allocations" CASCADE;
DROP TABLE IF EXISTS "receipt_allocations" CASCADE;

ALTER TABLE "bills"
  DROP COLUMN IF EXISTS "journal_entry_id";
ALTER TABLE "invoice_lines"
  DROP COLUMN IF EXISTS "revenue_account_id";
ALTER TABLE "invoices"
  DROP COLUMN IF EXISTS "journal_entry_id";
ALTER TABLE "journal_entries"
  DROP COLUMN IF EXISTS "source_id",
  DROP COLUMN IF EXISTS "source_type";

DROP TYPE IF EXISTS "ChecklistItemStatus";
DROP TYPE IF EXISTS "CloseRunStatus";
DROP TYPE IF EXISTS "AdjustmentStatus";
DROP TYPE IF EXISTS "AdjustmentItemType";
DROP TYPE IF EXISTS "CreditNoteKind";

-- Unbind OWNER_DRAWINGS, restoring the Profit Share accounts to roleless.
UPDATE "accounts"
   SET system_role = NULL, is_system = false
 WHERE system_role = 'OWNER_DRAWINGS';

-- Remove the six added accounts, but ONLY where nothing has been posted to
-- them. A rollback that deleted an account carrying journal lines would
-- either fail on the foreign key or destroy history; refusing to touch a
-- used account is the only safe behaviour, and leaving it behind is a
-- visible, harmless remnant rather than a silent loss.
DELETE FROM "accounts" a
 WHERE a.code IN ('1400', '2700', '3800', '6250', '6950', '4910')
   AND NOT EXISTS (SELECT 1 FROM journal_lines l WHERE l.account_id = a.id);

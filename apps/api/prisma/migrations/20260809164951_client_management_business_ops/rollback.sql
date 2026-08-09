-- Rollback for 20260809164951_client_management_business_ops
-- Purely additive migration (2 new tables, 1 new enum, nullable columns on
-- 4 existing tables) -- reverse in dependency order: drop invoices.deal_id
-- first (its FK references deals), then office_expenses (references
-- money_accounts/journal_entries/founders only, nothing references it back),
-- then deals, then the DealStatus enum only deals used, then the plain
-- additive columns on receipts/invoice_lines/clients.

ALTER TABLE "invoices" DROP COLUMN IF EXISTS "deal_id";

DROP TABLE IF EXISTS "office_expenses";
DROP TABLE IF EXISTS "deals";
DROP TYPE IF EXISTS "DealStatus";

ALTER TABLE "receipts" DROP COLUMN IF EXISTS "method";
ALTER TABLE "receipts" DROP COLUMN IF EXISTS "note";

ALTER TABLE "invoice_lines" DROP COLUMN IF EXISTS "quantity";
ALTER TABLE "invoice_lines" DROP COLUMN IF EXISTS "unit_price";

ALTER TABLE "clients" DROP COLUMN IF EXISTS "company_name";
ALTER TABLE "clients" DROP COLUMN IF EXISTS "phone";
ALTER TABLE "clients" DROP COLUMN IF EXISTS "email";
ALTER TABLE "clients" DROP COLUMN IF EXISTS "address";
ALTER TABLE "clients" DROP COLUMN IF EXISTS "logo_url";
ALTER TABLE "clients" DROP COLUMN IF EXISTS "notes";
ALTER TABLE "clients" DROP COLUMN IF EXISTS "notes_updated_at";

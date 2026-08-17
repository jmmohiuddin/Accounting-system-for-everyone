-- Rollback for 20260817052708_semantic_account_roles
-- Additive in shape (8 new columns on `accounts`, 4 new enums, 2 FKs, 2
-- plain indexes, 2 partial unique indexes) plus a data backfill that only
-- ever writes to columns this same migration created. Dropping the columns
-- therefore discards the backfill with them -- no pre-existing column is
-- read, written, or altered anywhere in the migration, so there is nothing
-- of the previous state to reconstruct.
--
-- Order: indexes and foreign keys first, then columns, then the enum types
-- last -- a type cannot be dropped while a column still references it.

DROP INDEX IF EXISTS "accounts_system_role_per_owner_key";

DROP INDEX IF EXISTS "accounts_system_role_business_wide_key";

DROP INDEX IF EXISTS "accounts_parent_account_id_idx";

DROP INDEX IF EXISTS "accounts_system_role_idx";

ALTER TABLE "accounts" DROP CONSTRAINT IF EXISTS "accounts_contra_of_account_id_fkey";

ALTER TABLE "accounts" DROP CONSTRAINT IF EXISTS "accounts_parent_account_id_fkey";

ALTER TABLE "accounts"
  DROP COLUMN IF EXISTS "system_role",
  DROP COLUMN IF EXISTS "liquidity_class",
  DROP COLUMN IF EXISTS "income_statement_class",
  DROP COLUMN IF EXISTS "cash_flow_class",
  DROP COLUMN IF EXISTS "parent_account_id",
  DROP COLUMN IF EXISTS "is_contra",
  DROP COLUMN IF EXISTS "contra_of_account_id",
  DROP COLUMN IF EXISTS "is_system";

DROP TYPE IF EXISTS "CashFlowClass";

DROP TYPE IF EXISTS "IncomeStatementClass";

DROP TYPE IF EXISTS "LiquidityClass";

DROP TYPE IF EXISTS "AccountRole";

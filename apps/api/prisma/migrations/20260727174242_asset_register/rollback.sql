-- ═══════════════════════════════════════════════════════════════════════
-- ROLLBACK for 20260727174242_asset_register
--
-- Two straightforward drops (assets table + its two dedicated enums), and
-- one genuinely trickier reversal: PostgreSQL has no `ALTER TYPE ... DROP
-- VALUE`, so undoing `ALTER TYPE "JournalEntryType" ADD VALUE
-- 'ASSET_DISPOSAL'` requires the standard rename-recreate-swap dance
-- below. This only succeeds if no row currently has entry_type =
-- 'ASSET_DISPOSAL' — exactly true on the disposable scratch database
-- verify-rollback.ts exercises this against (never the real database),
-- and correctly refuses to silently discard real disposal entries if
-- ever run anywhere else.
--
-- Order: assets table (and its FKs, dropped automatically with it) before
-- the two Asset-specific enums it references; JournalEntryType's value
-- removal last, mirroring the exact reverse of migration.sql's own order
-- (ADD VALUE ran before CREATE TABLE "assets").
-- ═══════════════════════════════════════════════════════════════════════

DROP TABLE IF EXISTS assets;

DROP TYPE IF EXISTS "AssetStatus";
DROP TYPE IF EXISTS "AssetCategory";

ALTER TYPE "JournalEntryType" RENAME TO "JournalEntryType_old";

CREATE TYPE "JournalEntryType" AS ENUM (
  'REVENUE',
  'EXPENSE',
  'CAPITAL_CONTRIBUTION',
  'CAPITAL_RETURN',
  'PROFIT_ALLOCATION',
  'LOSS_ALLOCATION',
  'PROFIT_WITHDRAWAL',
  'FORMAL_EQUITY_ADJUSTMENT',
  'TRANSFER',
  'ASSET_CONVERSION',
  'FOUNDER_LOAN',
  'FOUNDER_LOAN_REPAYMENT',
  'OPENING_BALANCE',
  'REVERSAL'
);

ALTER TABLE journal_entries
  ALTER COLUMN entry_type TYPE "JournalEntryType"
  USING (entry_type::text::"JournalEntryType");

DROP TYPE "JournalEntryType_old";

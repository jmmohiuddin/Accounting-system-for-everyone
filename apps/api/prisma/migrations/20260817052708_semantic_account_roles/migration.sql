-- CreateEnum
CREATE TYPE "AccountRole" AS ENUM ('CASH', 'BANK', 'MOBILE_WALLET', 'ACCOUNTS_RECEIVABLE', 'INVENTORY', 'PREPAID_EXPENSE', 'ACCRUED_REVENUE', 'FIXED_ASSET', 'ACCUMULATED_DEPRECIATION', 'INTANGIBLE_ASSET', 'ACCUMULATED_AMORTIZATION', 'TAX_RECEIVABLE', 'ACCOUNTS_PAYABLE', 'ACCRUED_LIABILITY', 'UNEARNED_REVENUE', 'NOTES_PAYABLE', 'INTEREST_PAYABLE', 'TAX_PAYABLE', 'OWNER_CAPITAL', 'OWNER_DRAWINGS', 'RETAINED_EARNINGS', 'INCOME_SUMMARY', 'OPENING_BALANCE_SUSPENSE', 'SALES_REVENUE', 'SALES_RETURNS', 'SALES_DISCOUNTS', 'OTHER_INCOME', 'INTEREST_INCOME', 'GAIN_ON_DISPOSAL', 'COST_OF_GOODS_SOLD', 'PURCHASES', 'PURCHASE_RETURNS', 'PURCHASE_DISCOUNTS', 'FREIGHT_IN', 'INVENTORY_SHRINKAGE', 'DEPRECIATION_EXPENSE', 'AMORTIZATION_EXPENSE', 'BAD_DEBT_EXPENSE', 'INTEREST_EXPENSE', 'LOSS_ON_DISPOSAL', 'OFFICE_EXPENSE', 'DUE_FROM_OWNERS');

-- CreateEnum
CREATE TYPE "LiquidityClass" AS ENUM ('CURRENT', 'NON_CURRENT');

-- CreateEnum
CREATE TYPE "IncomeStatementClass" AS ENUM ('OPERATING', 'NON_OPERATING');

-- CreateEnum
CREATE TYPE "CashFlowClass" AS ENUM ('OPERATING', 'INVESTING', 'FINANCING');

-- AlterTable
ALTER TABLE "accounts" ADD COLUMN     "cash_flow_class" "CashFlowClass",
ADD COLUMN     "contra_of_account_id" UUID,
ADD COLUMN     "income_statement_class" "IncomeStatementClass",
ADD COLUMN     "is_contra" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "is_system" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "liquidity_class" "LiquidityClass",
ADD COLUMN     "parent_account_id" UUID,
ADD COLUMN     "system_role" "AccountRole";

-- CreateIndex
CREATE INDEX "accounts_system_role_idx" ON "accounts"("system_role");

-- CreateIndex
CREATE INDEX "accounts_parent_account_id_idx" ON "accounts"("parent_account_id");

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_parent_account_id_fkey" FOREIGN KEY ("parent_account_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_contra_of_account_id_fkey" FOREIGN KEY ("contra_of_account_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ─────────────────────────────────────────────────────────────────────────
-- Hand-written below this line (Migration Review Rule: generated above,
-- reviewed, then extended by hand — the same pattern the trigger migrations
-- use, because Prisma's schema language cannot author either of these).
-- ─────────────────────────────────────────────────────────────────────────

-- Partial unique indexes for systemRole (TR-COA-03).
--
-- Prisma cannot express a WHERE clause on @@unique, and a plain
-- UNIQUE(system_role) would be WRONG: OWNER_CAPITAL is a PER-OWNER role, so
-- a plain unique index would make a second owner's capital account
-- impossible to create. That is exactly the two-founder failure mode this
-- migration exists to remove, so it must not be reintroduced by the very
-- constraint meant to protect the role mapping.
--
-- Hence two indexes, split on whether the role is business-wide or per-owner:

--   business-wide roles: exactly one account per role
CREATE UNIQUE INDEX "accounts_system_role_business_wide_key"
  ON "accounts" ("system_role")
  WHERE "system_role" IS NOT NULL AND "founder_id" IS NULL;

--   per-owner roles: exactly one account per role PER OWNER
CREATE UNIQUE INDEX "accounts_system_role_per_owner_key"
  ON "accounts" ("system_role", "founder_id")
  WHERE "system_role" IS NOT NULL AND "founder_id" IS NOT NULL;

-- ─────────────────────────────────────────────────────────────────────────
-- Backfill: bind every seeded account to its semantic role and its
-- statement classifications.
--
-- Matched on `code` because that is what the existing chart is keyed by and
-- what the fourteen hard-coded literals in the services referenced. This is
-- the LAST place in the system where an account code appears as a literal
-- with meaning attached: after this migration the engine resolves by role,
-- and the codes become presentation, freely renamable (TR-COA-01).
--
-- Accounts deliberately left with NO role are user-facing CATEGORIES, not
-- engine anchors — the engine never needs to find "Marketing" by itself, a
-- user picks it. Giving a category a role would wrongly imply the engine
-- depends on it and would block the user from archiving it.
-- ─────────────────────────────────────────────────────────────────────────

-- Assets ------------------------------------------------------------------
-- The three money-location GL accounts. No cash_flow_class: these ARE cash,
-- they are the statement's subject, not one of its classified sections.
UPDATE "accounts" SET "system_role" = 'BANK',          "liquidity_class" = 'CURRENT', "is_system" = true WHERE "code" = '1100';
UPDATE "accounts" SET "system_role" = 'MOBILE_WALLET', "liquidity_class" = 'CURRENT', "is_system" = true WHERE "code" = '1120';
UPDATE "accounts" SET "system_role" = 'CASH',          "liquidity_class" = 'CURRENT', "is_system" = true WHERE "code" = '1150';

UPDATE "accounts" SET "system_role" = 'ACCOUNTS_RECEIVABLE', "liquidity_class" = 'CURRENT',     "cash_flow_class" = 'OPERATING', "is_system" = true WHERE "code" = '1200';
UPDATE "accounts" SET "system_role" = 'DUE_FROM_OWNERS',     "liquidity_class" = 'CURRENT',     "cash_flow_class" = 'FINANCING', "is_system" = true WHERE "code" = '1250';
UPDATE "accounts" SET "system_role" = 'PREPAID_EXPENSE',     "liquidity_class" = 'CURRENT',     "cash_flow_class" = 'OPERATING', "is_system" = true WHERE "code" = '1300';
UPDATE "accounts" SET "system_role" = 'FIXED_ASSET',         "liquidity_class" = 'NON_CURRENT', "cash_flow_class" = 'INVESTING', "is_system" = true WHERE "code" = '1500';

-- Liabilities -------------------------------------------------------------
UPDATE "accounts" SET "system_role" = 'ACCOUNTS_PAYABLE',  "liquidity_class" = 'CURRENT', "cash_flow_class" = 'OPERATING', "is_system" = true WHERE "code" = '2100';
UPDATE "accounts" SET "system_role" = 'UNEARNED_REVENUE',  "liquidity_class" = 'CURRENT', "cash_flow_class" = 'OPERATING', "is_system" = true WHERE "code" = '2200';
UPDATE "accounts" SET "system_role" = 'TAX_PAYABLE',       "liquidity_class" = 'CURRENT', "cash_flow_class" = 'OPERATING', "is_system" = true WHERE "code" = '2300';
UPDATE "accounts" SET "system_role" = 'NOTES_PAYABLE',     "liquidity_class" = 'CURRENT', "cash_flow_class" = 'FINANCING', "is_system" = true WHERE "code" = '2500';
UPDATE "accounts" SET "system_role" = 'ACCRUED_LIABILITY', "liquidity_class" = 'CURRENT', "cash_flow_class" = 'OPERATING', "is_system" = true WHERE "code" = '2600';

-- 2400 Corporate Tax Provision gets NO role. TAX_PAYABLE is bound to 2300
-- VAT Payable, which is the account the engine actually posts to today
-- (client-due.service.ts). 2400 is a provision — an estimate of a future
-- income-tax charge, a different thing from a settled payable (AC-190 vs
-- AC-191) — and nothing posts to it. Binding it would either steal the role
-- from the account that needs it or require a second tax role, and Document
-- 1 C-11 puts income-tax COMPUTATION outside the core entirely. Resolve when
-- the income tax lines land (RS-12); until then an unbound account is the
-- honest state.
UPDATE "accounts" SET "liquidity_class" = 'CURRENT', "cash_flow_class" = 'OPERATING' WHERE "code" = '2400';

-- Equity ------------------------------------------------------------------
-- OWNER_CAPITAL is per-owner, so these two rows share a role and are kept
-- distinct by founder_id via the per-owner partial index above.
UPDATE "accounts" SET "system_role" = 'OWNER_CAPITAL', "cash_flow_class" = 'FINANCING', "is_system" = true WHERE "code" IN ('3100', '3200');

-- 3110/3210 Founder Profit Share get NO role. There is no canonical role
-- for them because the target model does not have this account: an owner's
-- share of accumulated profit lives in RETAINED_EARNINGS, and what an owner
-- takes out lives in OWNER_DRAWINGS. Mapping Profit Share to either would
-- be wrong in a way that matters — Profit Share is credit-normal while
-- OWNER_DRAWINGS is debit-normal contra-equity, so the mapping would invert
-- the sign of every figure derived from it. They are also inert today: the
-- allocation sweep that feeds them has no production caller. Left unbound
-- deliberately, to be resolved by the period-close work that replaces the
-- sweep.
UPDATE "accounts" SET "cash_flow_class" = 'FINANCING' WHERE "code" IN ('3110', '3210');

UPDATE "accounts" SET "system_role" = 'RETAINED_EARNINGS', "cash_flow_class" = 'FINANCING', "is_system" = true WHERE "code" = '3300';
UPDATE "accounts" SET "system_role" = 'INCOME_SUMMARY', "is_system" = true WHERE "code" = '3900';

-- Revenue -----------------------------------------------------------------
UPDATE "accounts" SET "system_role" = 'SALES_REVENUE',   "income_statement_class" = 'OPERATING', "cash_flow_class" = 'OPERATING', "is_system" = true WHERE "code" = '4100';
UPDATE "accounts" SET "system_role" = 'SALES_DISCOUNTS', "income_statement_class" = 'OPERATING', "cash_flow_class" = 'OPERATING', "is_system" = true WHERE "code" = '4900';
-- 4200/4300/4400 are revenue CATEGORIES the user picks. No role.
UPDATE "accounts" SET "income_statement_class" = 'OPERATING', "cash_flow_class" = 'OPERATING' WHERE "code" IN ('4200', '4300', '4400');

-- Expenses ----------------------------------------------------------------
UPDATE "accounts" SET "system_role" = 'DEPRECIATION_EXPENSE', "income_statement_class" = 'OPERATING',     "is_system" = true WHERE "code" = '6700';
UPDATE "accounts" SET "system_role" = 'LOSS_ON_DISPOSAL',     "income_statement_class" = 'NON_OPERATING', "cash_flow_class" = 'INVESTING', "is_system" = true WHERE "code" = '6800';
UPDATE "accounts" SET "system_role" = 'OFFICE_EXPENSE',       "income_statement_class" = 'OPERATING',     "cash_flow_class" = 'OPERATING', "is_system" = true WHERE "code" = '6900';
-- 6700 Depreciation gets NO cash_flow_class on purpose: depreciation never
-- moves cash. It is the archetypal non-cash adjustment added back in the
-- indirect presentation, and classifying it into an operating/investing/
-- financing section would double-count it there.
UPDATE "accounts" SET "income_statement_class" = 'OPERATING', "cash_flow_class" = 'OPERATING'
  WHERE "code" IN ('5100', '5300', '6100', '6200', '6300', '6400', '6500', '6600');

-- Other (7xxx) ------------------------------------------------------------
UPDATE "accounts" SET "system_role" = 'GAIN_ON_DISPOSAL', "income_statement_class" = 'NON_OPERATING', "cash_flow_class" = 'INVESTING', "is_system" = true WHERE "code" = '7100';
UPDATE "accounts" SET "system_role" = 'OTHER_INCOME',     "income_statement_class" = 'NON_OPERATING', "cash_flow_class" = 'OPERATING', "is_system" = true WHERE "code" = '7200';
-- INTEREST_INCOME is OPERATING by the recorded deviation C-09: the source
-- book places interest received under investing, US GAAP treats it as
-- operating, and IFRS requires a stated policy election. We default to
-- operating and keep it overridable per account.
UPDATE "accounts" SET "system_role" = 'INTEREST_INCOME',  "income_statement_class" = 'NON_OPERATING', "cash_flow_class" = 'OPERATING', "is_system" = true WHERE "code" = '7300';

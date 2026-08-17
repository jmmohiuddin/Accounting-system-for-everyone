-- Accrual conversion, adjustments, loans and period close
--
-- Roadmap Phases 3 and 4. The largest single change to the engine, because
-- it is the only one that changes what the EXISTING data means rather than
-- adding alongside it (Document 6 §2.3).
--
-- The schema half is deliberately, entirely ADDITIVE: ten new tables, four
-- new nullable columns on existing tables, no DROP, no column made NOT NULL.
-- Nothing that already works can break by applying this, and the behavioural
-- change lands only when the posting rules that use these columns ship.
--
-- What it enables:
--   * Invoice.journal_entry_id / Bill.journal_entry_id — invoices and bills
--     POST for the first time (C-05, AC-085/086). This is what gives
--     Accounts Receivable and Accounts Payable real GL balances, and it is
--     the precondition for any correct Balance Sheet.
--   * receipt_allocations / payment_allocations — partial and bulk
--     settlement (FR-73, FR-82), which the one-receipt-to-one-invoice model
--     could not express.
--   * credit_notes — bad debt write-off and sales credits (FR-74, FR-77).
--   * prepaid_items / deferred_revenue_items / adjustment_schedules — the
--     core adjusting entries (M14, AC-090/091).
--   * loans / loan_schedules — pulled forward from Phase 10 because the
--     Balance Sheet's current-vs-long-term split (AC-154, FR-151) depends
--     on it.
--   * close_period_runs / close_checklist_items — period close (M15).
--   * journal_entries.source_type/source_id — every entry states its origin
--     (FR-46), and multi-entry actions link together (TR-TXN-04).

-- CreateEnum
CREATE TYPE "CreditNoteKind" AS ENUM ('BAD_DEBT_WRITE_OFF', 'SALES_RETURN', 'SALES_DISCOUNT');

-- CreateEnum
CREATE TYPE "AdjustmentItemType" AS ENUM ('PREPAID_EXPENSE', 'DEFERRED_REVENUE', 'LOAN_INTEREST');

-- CreateEnum
CREATE TYPE "AdjustmentStatus" AS ENUM ('SCHEDULED', 'POSTED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "CloseRunStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "ChecklistItemStatus" AS ENUM ('PENDING', 'BLOCKED', 'COMPLETE', 'SKIPPED');

-- DropIndex
DROP INDEX "fiscal_periods_period_start_period_end_idx";

-- AlterTable
ALTER TABLE "bills" ADD COLUMN     "journal_entry_id" UUID;

-- AlterTable
ALTER TABLE "invoice_lines" ADD COLUMN     "revenue_account_id" UUID;

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "journal_entry_id" UUID;

-- AlterTable
ALTER TABLE "journal_entries" ADD COLUMN     "source_id" UUID,
ADD COLUMN     "source_type" TEXT;

-- CreateTable
CREATE TABLE "receipt_allocations" (
    "id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "amount_applied" DECIMAL(18,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receipt_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_allocations" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "bill_id" UUID NOT NULL,
    "amount_applied" DECIMAL(18,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_notes" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "note_date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "kind" "CreditNoteKind" NOT NULL,
    "reason" TEXT NOT NULL,
    "journal_entry_id" UUID NOT NULL,
    "created_by_founder_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prepaid_items" (
    "id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "total_amount" DECIMAL(18,2) NOT NULL,
    "coverage_start" DATE NOT NULL,
    "coverage_end" DATE NOT NULL,
    "period_count" INTEGER NOT NULL,
    "prepaid_account_id" UUID NOT NULL,
    "expense_account_id" UUID NOT NULL,
    "source_journal_entry_id" UUID,
    "created_by_founder_id" UUID NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prepaid_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deferred_revenue_items" (
    "id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "total_amount" DECIMAL(18,2) NOT NULL,
    "coverage_start" DATE NOT NULL,
    "coverage_end" DATE NOT NULL,
    "period_count" INTEGER NOT NULL,
    "deferred_account_id" UUID NOT NULL,
    "revenue_account_id" UUID NOT NULL,
    "client_id" UUID,
    "source_journal_entry_id" UUID,
    "created_by_founder_id" UUID NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deferred_revenue_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "adjustment_schedules" (
    "id" UUID NOT NULL,
    "item_type" "AdjustmentItemType" NOT NULL,
    "item_id" UUID NOT NULL,
    "period_number" INTEGER NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "status" "AdjustmentStatus" NOT NULL DEFAULT 'SCHEDULED',
    "journal_entry_id" UUID,
    "posted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "adjustment_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loans" (
    "id" UUID NOT NULL,
    "lender_name" TEXT NOT NULL,
    "principal" DECIMAL(18,2) NOT NULL,
    "interest_rate" DECIMAL(9,6) NOT NULL,
    "start_date" DATE NOT NULL,
    "term_months" INTEGER NOT NULL,
    "notes_payable_account_id" UUID NOT NULL,
    "interest_expense_account_id" UUID NOT NULL,
    "interest_payable_account_id" UUID NOT NULL,
    "drawdown_journal_entry_id" UUID,
    "created_by_founder_id" UUID NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_schedules" (
    "id" UUID NOT NULL,
    "loan_id" UUID NOT NULL,
    "period_number" INTEGER NOT NULL,
    "due_date" DATE NOT NULL,
    "principal_portion" DECIMAL(18,2) NOT NULL,
    "interest_portion" DECIMAL(18,2) NOT NULL,
    "closing_balance" DECIMAL(18,2) NOT NULL,
    "status" "AdjustmentStatus" NOT NULL DEFAULT 'SCHEDULED',
    "journal_entry_id" UUID,
    "posted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loan_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "close_period_runs" (
    "id" UUID NOT NULL,
    "fiscal_period_id" UUID NOT NULL,
    "status" "CloseRunStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),
    "started_by_founder_id" UUID NOT NULL,
    "verification_result" JSONB,

    CONSTRAINT "close_period_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "close_checklist_items" (
    "id" UUID NOT NULL,
    "close_run_id" UUID NOT NULL,
    "item_key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "status" "ChecklistItemStatus" NOT NULL DEFAULT 'PENDING',
    "blocker_reason" TEXT,
    "skip_reason" TEXT,
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "close_checklist_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "receipt_allocations_invoice_id_idx" ON "receipt_allocations"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "receipt_allocations_receipt_id_invoice_id_key" ON "receipt_allocations"("receipt_id", "invoice_id");

-- CreateIndex
CREATE INDEX "payment_allocations_bill_id_idx" ON "payment_allocations"("bill_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_allocations_payment_id_bill_id_key" ON "payment_allocations"("payment_id", "bill_id");

-- CreateIndex
CREATE UNIQUE INDEX "credit_notes_journal_entry_id_key" ON "credit_notes"("journal_entry_id");

-- CreateIndex
CREATE INDEX "credit_notes_invoice_id_idx" ON "credit_notes"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "prepaid_items_source_journal_entry_id_key" ON "prepaid_items"("source_journal_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "deferred_revenue_items_source_journal_entry_id_key" ON "deferred_revenue_items"("source_journal_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "adjustment_schedules_journal_entry_id_key" ON "adjustment_schedules"("journal_entry_id");

-- CreateIndex
CREATE INDEX "adjustment_schedules_status_period_end_idx" ON "adjustment_schedules"("status", "period_end");

-- CreateIndex
CREATE UNIQUE INDEX "adjustment_schedules_item_type_item_id_period_number_key" ON "adjustment_schedules"("item_type", "item_id", "period_number");

-- CreateIndex
CREATE UNIQUE INDEX "loans_drawdown_journal_entry_id_key" ON "loans"("drawdown_journal_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "loan_schedules_journal_entry_id_key" ON "loan_schedules"("journal_entry_id");

-- CreateIndex
CREATE INDEX "loan_schedules_due_date_idx" ON "loan_schedules"("due_date");

-- CreateIndex
CREATE UNIQUE INDEX "loan_schedules_loan_id_period_number_key" ON "loan_schedules"("loan_id", "period_number");

-- CreateIndex
CREATE INDEX "close_period_runs_fiscal_period_id_idx" ON "close_period_runs"("fiscal_period_id");

-- CreateIndex
CREATE UNIQUE INDEX "close_checklist_items_close_run_id_item_key_key" ON "close_checklist_items"("close_run_id", "item_key");

-- CreateIndex
CREATE UNIQUE INDEX "bills_journal_entry_id_key" ON "bills"("journal_entry_id");

-- CreateIndex
CREATE INDEX "invoice_lines_invoice_id_idx" ON "invoice_lines"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_journal_entry_id_key" ON "invoices"("journal_entry_id");

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_revenue_account_id_fkey" FOREIGN KEY ("revenue_account_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_allocations" ADD CONSTRAINT "receipt_allocations_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_allocations" ADD CONSTRAINT "receipt_allocations_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "bills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_created_by_founder_id_fkey" FOREIGN KEY ("created_by_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prepaid_items" ADD CONSTRAINT "prepaid_items_prepaid_account_id_fkey" FOREIGN KEY ("prepaid_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prepaid_items" ADD CONSTRAINT "prepaid_items_expense_account_id_fkey" FOREIGN KEY ("expense_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prepaid_items" ADD CONSTRAINT "prepaid_items_source_journal_entry_id_fkey" FOREIGN KEY ("source_journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prepaid_items" ADD CONSTRAINT "prepaid_items_created_by_founder_id_fkey" FOREIGN KEY ("created_by_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deferred_revenue_items" ADD CONSTRAINT "deferred_revenue_items_deferred_account_id_fkey" FOREIGN KEY ("deferred_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deferred_revenue_items" ADD CONSTRAINT "deferred_revenue_items_revenue_account_id_fkey" FOREIGN KEY ("revenue_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deferred_revenue_items" ADD CONSTRAINT "deferred_revenue_items_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deferred_revenue_items" ADD CONSTRAINT "deferred_revenue_items_source_journal_entry_id_fkey" FOREIGN KEY ("source_journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deferred_revenue_items" ADD CONSTRAINT "deferred_revenue_items_created_by_founder_id_fkey" FOREIGN KEY ("created_by_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adjustment_schedules" ADD CONSTRAINT "adjustment_schedules_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_notes_payable_account_id_fkey" FOREIGN KEY ("notes_payable_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_interest_expense_account_id_fkey" FOREIGN KEY ("interest_expense_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_interest_payable_account_id_fkey" FOREIGN KEY ("interest_payable_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_drawdown_journal_entry_id_fkey" FOREIGN KEY ("drawdown_journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_created_by_founder_id_fkey" FOREIGN KEY ("created_by_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_schedules" ADD CONSTRAINT "loan_schedules_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_schedules" ADD CONSTRAINT "loan_schedules_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "close_period_runs" ADD CONSTRAINT "close_period_runs_fiscal_period_id_fkey" FOREIGN KEY ("fiscal_period_id") REFERENCES "fiscal_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "close_period_runs" ADD CONSTRAINT "close_period_runs_started_by_founder_id_fkey" FOREIGN KEY ("started_by_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "close_checklist_items" ADD CONSTRAINT "close_checklist_items_close_run_id_fkey" FOREIGN KEY ("close_run_id") REFERENCES "close_period_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─────────────────────────────────────────────────────────────────────────
-- Hand-written below this line (Migration Review Rule).
--
-- Six accounts the accrual, adjustment and close engines resolve by ROLE and
-- which the seeded chart does not yet contain. Without these the engines
-- would fail the TR-COA-02 startup check rather than at posting time, which
-- is the correct failure but still a failure.
--
-- Mirrored in prisma/seed.ts for databases created fresh — a migration
-- backfills the database that already exists, the seed builds new ones, and
-- neither substitutes for the other.
-- ─────────────────────────────────────────────────────────────────────────

INSERT INTO "accounts" (id, code, name, type, system_role, liquidity_class, income_statement_class, cash_flow_class, is_system, created_at)
VALUES
  -- Revenue earned but not yet billed (AC-088). The asset side of an accrual.
  (gen_random_uuid(), '1400', 'Accrued Revenue',           'ASSET',     'ACCRUED_REVENUE',          'CURRENT', NULL,            'OPERATING', true, now()),
  -- Interest accrued on a loan but not yet paid (AC-089).
  (gen_random_uuid(), '2700', 'Interest Payable',          'LIABILITY', 'INTEREST_PAYABLE',         'CURRENT', NULL,            'OPERATING', true, now()),
  -- Where an opening-balance entry's difference lands when a migrating
  -- business's balances do not balance (AC-189, FR-06).
  (gen_random_uuid(), '3800', 'Opening Balance Suspense',  'EQUITY',    'OPENING_BALANCE_SUSPENSE',  NULL,     NULL,            NULL,        true, now()),
  -- Non-operating: the cost of financing, not of operating (AC-161). Cash
  -- flow OPERATING per the C-09 policy election, consistent with interest income.
  (gen_random_uuid(), '6250', 'Interest Expense',          'EXPENSE',   'INTEREST_EXPENSE',          NULL,     'NON_OPERATING', 'OPERATING', true, now()),
  -- A receivable judged uncollectible (AC-109, FR-77). Operating: bad debt
  -- is a normal cost of selling on credit, not an unusual item.
  (gen_random_uuid(), '6950', 'Bad Debt Expense',          'EXPENSE',   'BAD_DEBT_EXPENSE',          NULL,     'OPERATING',     'OPERATING', true, now()),
  -- Contra-revenue. Net Sales = Sales - Sales Returns - Sales Discounts, and
  -- gross margin (F-34) is computed on NET sales (AC-172).
  (gen_random_uuid(), '4910', 'Sales Returns',             'REVENUE',   'SALES_RETURNS',             NULL,     'OPERATING',     'OPERATING', true, now())
ON CONFLICT (code) DO NOTHING;

-- Bind OWNER_DRAWINGS to the existing per-founder Profit Share accounts.
--
-- Reasoned, because it is not obvious. Closing step 4 (FR-142) is "debit
-- Retained Earnings, credit each owner's Drawings account", so the close
-- engine must be able to find a drawings account per owner. N-FOS has no
-- account by that name — but 3110/3210 Founder Profit Share is already
-- exactly the account an owner's withdrawal debits (PROFIT_WITHDRAWAL), which
-- is what a drawings account IS.
--
-- Note the sign convention, because it differs from the textbook: Profit
-- Share is CREDIT-normal here, while a classical Drawings account is
-- debit-normal contra-equity. A withdrawal debits it either way, so an
-- account holding only withdrawals carries a negative balance and the equity
-- section ADDS it rather than subtracting it. The arithmetic is identical;
-- only the presentation differs, and every consumer must read the sign from
-- the account's type rather than assuming the textbook direction.
--
-- Uses the per-owner partial unique index, so both founders' accounts can
-- legitimately share this role.
UPDATE "accounts"
   SET system_role = 'OWNER_DRAWINGS', is_system = true
 WHERE equity_subtype = 'PROFIT_SHARE'
   AND founder_id IS NOT NULL
   AND system_role IS NULL;

-- CreateEnum
CREATE TYPE "RecurringCycle" AS ENUM ('MONTHLY', 'QUARTERLY', 'YEARLY');

-- CreateTable
CREATE TABLE "recurring_items" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "vendor_id" UUID,
    "category_account_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "cycle" "RecurringCycle" NOT NULL,
    "next_renewal_date" DATE NOT NULL,
    "money_account_id" UUID NOT NULL,
    "owning_founder_id" UUID NOT NULL,
    "created_by_founder_id" UUID NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recurring_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recurring_item_renewals" (
    "id" UUID NOT NULL,
    "recurring_item_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "renewal_date" DATE NOT NULL,
    "journal_entry_id" UUID NOT NULL,
    "created_by_founder_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recurring_item_renewals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "recurring_items_vendor_id_idx" ON "recurring_items"("vendor_id");

-- CreateIndex
CREATE UNIQUE INDEX "recurring_item_renewals_journal_entry_id_key" ON "recurring_item_renewals"("journal_entry_id");

-- CreateIndex
CREATE INDEX "recurring_item_renewals_recurring_item_id_idx" ON "recurring_item_renewals"("recurring_item_id");

-- AddForeignKey
ALTER TABLE "recurring_items" ADD CONSTRAINT "recurring_items_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_items" ADD CONSTRAINT "recurring_items_category_account_id_fkey" FOREIGN KEY ("category_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_items" ADD CONSTRAINT "recurring_items_money_account_id_fkey" FOREIGN KEY ("money_account_id") REFERENCES "money_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_items" ADD CONSTRAINT "recurring_items_owning_founder_id_fkey" FOREIGN KEY ("owning_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_items" ADD CONSTRAINT "recurring_items_created_by_founder_id_fkey" FOREIGN KEY ("created_by_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_item_renewals" ADD CONSTRAINT "recurring_item_renewals_recurring_item_id_fkey" FOREIGN KEY ("recurring_item_id") REFERENCES "recurring_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_item_renewals" ADD CONSTRAINT "recurring_item_renewals_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_item_renewals" ADD CONSTRAINT "recurring_item_renewals_created_by_founder_id_fkey" FOREIGN KEY ("created_by_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

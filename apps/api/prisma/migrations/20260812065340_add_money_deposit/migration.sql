-- CreateEnum
CREATE TYPE "MoneyDepositReason" AS ENUM ('OWNER_CAPITAL', 'CLIENT_PAYMENT', 'OTHER_INCOME', 'FOUNDER_LOAN');

-- CreateTable
CREATE TABLE "money_deposits" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "money_account_id" UUID NOT NULL,
    "reason" "MoneyDepositReason" NOT NULL,
    "related_founder_id" UUID,
    "note" TEXT,
    "journal_entry_id" UUID NOT NULL,
    "created_by_founder_id" UUID NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "money_deposits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "money_deposits_journal_entry_id_key" ON "money_deposits"("journal_entry_id");

-- AddForeignKey
ALTER TABLE "money_deposits" ADD CONSTRAINT "money_deposits_money_account_id_fkey" FOREIGN KEY ("money_account_id") REFERENCES "money_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "money_deposits" ADD CONSTRAINT "money_deposits_related_founder_id_fkey" FOREIGN KEY ("related_founder_id") REFERENCES "founders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "money_deposits" ADD CONSTRAINT "money_deposits_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "money_deposits" ADD CONSTRAINT "money_deposits_created_by_founder_id_fkey" FOREIGN KEY ("created_by_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

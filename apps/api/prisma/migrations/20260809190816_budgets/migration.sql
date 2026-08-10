-- CreateTable
CREATE TABLE "budgets" (
    "id" UUID NOT NULL,
    "category_account_id" UUID NOT NULL,
    "month" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "created_by_founder_id" UUID NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "budgets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "budgets_category_account_id_month_idx" ON "budgets"("category_account_id", "month");

-- AddForeignKey
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_category_account_id_fkey" FOREIGN KEY ("category_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_created_by_founder_id_fkey" FOREIGN KEY ("created_by_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

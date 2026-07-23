-- CreateTable
CREATE TABLE "bill_number_counters" (
    "year" INTEGER NOT NULL,
    "last_sequence" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "bill_number_counters_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "vendors" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "contact_info" TEXT,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vendors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bills" (
    "id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "bill_number" TEXT NOT NULL DEFAULT '',
    "vendor_reference_number" TEXT,
    "bill_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "category_account_id" UUID NOT NULL,
    "subtotal" DECIMAL(18,2) NOT NULL,
    "created_by_founder_id" UUID NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bill_lines" (
    "id" UUID NOT NULL,
    "bill_id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "bill_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "bill_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "money_account_id" UUID NOT NULL,
    "paid_date" DATE NOT NULL,
    "journal_entry_id" UUID NOT NULL,
    "created_by_founder_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bills_bill_number_key" ON "bills"("bill_number");

-- CreateIndex
CREATE INDEX "bills_vendor_id_idx" ON "bills"("vendor_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_journal_entry_id_key" ON "payments"("journal_entry_id");

-- CreateIndex
CREATE INDEX "payments_bill_id_idx" ON "payments"("bill_id");

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_category_account_id_fkey" FOREIGN KEY ("category_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_created_by_founder_id_fkey" FOREIGN KEY ("created_by_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_lines" ADD CONSTRAINT "bill_lines_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "bills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "bills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_money_account_id_fkey" FOREIGN KEY ("money_account_id") REFERENCES "money_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_journal_entry_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_created_by_founder_id_fkey" FOREIGN KEY ("created_by_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Trigger 9 — Bill Number Assignment (founder decision 2026-07-23,
-- Vendor Due, Architecture §14.2). See prisma/triggers.sql for the full
-- reasoning comment; pasted here per the Migration Review Rule.

CREATE OR REPLACE FUNCTION assign_bill_number()
RETURNS TRIGGER AS $$
DECLARE
  bill_year INT;
  next_seq INT;
BEGIN
  bill_year := EXTRACT(YEAR FROM (NOW() AT TIME ZONE 'UTC'));

  INSERT INTO bill_number_counters (year, last_sequence)
    VALUES (bill_year, 1)
    ON CONFLICT (year) DO UPDATE
      SET last_sequence = bill_number_counters.last_sequence + 1
    RETURNING last_sequence INTO next_seq;

  NEW.bill_number := 'BILL-' || bill_year::text || '-' || LPAD(next_seq::text, 6, '0');

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_9_bill_number
  BEFORE INSERT ON bills
  FOR EACH ROW
  EXECUTE FUNCTION assign_bill_number();

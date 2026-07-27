-- CreateEnum
CREATE TYPE "AssetCategory" AS ENUM ('EQUIPMENT', 'FURNITURE', 'ELECTRONICS', 'VEHICLE', 'OTHER');

-- CreateEnum
CREATE TYPE "AssetStatus" AS ENUM ('IN_USE', 'IDLE', 'SOLD', 'DISPOSED');

-- AlterEnum
ALTER TYPE "JournalEntryType" ADD VALUE 'ASSET_DISPOSAL';

-- CreateTable
CREATE TABLE "assets" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" "AssetCategory" NOT NULL,
    "status" "AssetStatus" NOT NULL DEFAULT 'IN_USE',
    "purchase_date" DATE NOT NULL,
    "cost" DECIMAL(18,2) NOT NULL,
    "notes" TEXT,
    "acquisition_journal_entry_id" UUID NOT NULL,
    "created_by_founder_id" UUID NOT NULL,
    "disposal_journal_entry_id" UUID,
    "disposal_proceeds" DECIMAL(18,2),
    "disposed_at" TIMESTAMPTZ(3),
    "disposed_by_founder_id" UUID,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "assets_acquisition_journal_entry_id_key" ON "assets"("acquisition_journal_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "assets_disposal_journal_entry_id_key" ON "assets"("disposal_journal_entry_id");

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_acquisition_journal_entry_id_fkey" FOREIGN KEY ("acquisition_journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_created_by_founder_id_fkey" FOREIGN KEY ("created_by_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_disposal_journal_entry_id_fkey" FOREIGN KEY ("disposal_journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_disposed_by_founder_id_fkey" FOREIGN KEY ("disposed_by_founder_id") REFERENCES "founders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

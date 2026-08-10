-- CreateTable
CREATE TABLE "documents" (
    "id" UUID NOT NULL,
    "original_filename" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "file_checksum" TEXT NOT NULL,
    "document_type" TEXT NOT NULL,
    "linked_entity_type" TEXT NOT NULL,
    "linked_entity_id" UUID NOT NULL,
    "uploaded_by_founder_id" UUID NOT NULL,
    "version_of_document_id" UUID,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "documents_linked_entity_type_linked_entity_id_idx" ON "documents"("linked_entity_type", "linked_entity_id");

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_uploaded_by_founder_id_fkey" FOREIGN KEY ("uploaded_by_founder_id") REFERENCES "founders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_version_of_document_id_fkey" FOREIGN KEY ("version_of_document_id") REFERENCES "documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

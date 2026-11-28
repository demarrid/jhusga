-- AlterTable
ALTER TABLE "Document" ADD COLUMN "slug" TEXT;

-- CreateTable
CREATE TABLE "DocumentSlug" (
    "slug" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentSlug_pkey" PRIMARY KEY ("slug")
);

-- CreateIndex
CREATE UNIQUE INDEX "Document_slug_key" ON "Document"("slug");

-- CreateIndex
CREATE INDEX "DocumentSlug_documentId_idx" ON "DocumentSlug"("documentId");

-- AddForeignKey
ALTER TABLE "DocumentSlug" ADD CONSTRAINT "DocumentSlug_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

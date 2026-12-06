-- AlterTable
ALTER TABLE "EditionLink" ADD COLUMN "sourceRef" TEXT;

-- CreateIndex
CREATE INDEX "EditionLink_frIsbn13_idx" ON "EditionLink"("frIsbn13");

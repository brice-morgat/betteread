-- AlterTable
ALTER TABLE "SyncLink" ADD COLUMN "tokenHash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "SyncLink_tokenHash_key" ON "SyncLink"("tokenHash");

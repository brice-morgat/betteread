-- CreateTable
CREATE TABLE "EditionLink" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "method" TEXT,
    "frTitle" TEXT,
    "frAuthors" TEXT,
    "frIsbn13" TEXT,
    "frGoogleId" TEXT,
    "frCoverUrl" TEXT,
    "checkedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "BookTag" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BookTag_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BookTag_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Shelf" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'custom',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "description" TEXT,
    "sort" TEXT NOT NULL DEFAULT 'added',
    "source" TEXT NOT NULL DEFAULT 'local',
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Shelf_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Shelf" ("createdAt", "id", "kind", "name", "userId") SELECT "createdAt", "id", "kind", "name", "userId" FROM "Shelf";
DROP TABLE "Shelf";
ALTER TABLE "new_Shelf" RENAME TO "Shelf";
CREATE UNIQUE INDEX "Shelf_userId_name_key" ON "Shelf"("userId", "name");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "EditionLink_key_key" ON "EditionLink"("key");

-- CreateIndex
CREATE INDEX "EditionLink_status_checkedAt_idx" ON "EditionLink"("status", "checkedAt");

-- CreateIndex
CREATE INDEX "BookTag_userId_slug_idx" ON "BookTag"("userId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "BookTag_userId_bookId_slug_key" ON "BookTag"("userId", "bookId", "slug");


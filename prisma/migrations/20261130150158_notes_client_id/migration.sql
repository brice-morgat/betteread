-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ReadingNote" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "page" INTEGER,
    "isQuote" BOOLEAN NOT NULL DEFAULT false,
    "clientId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReadingNote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ReadingNote_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_ReadingNote" ("bookId", "content", "createdAt", "id", "isQuote", "page", "userId") SELECT "bookId", "content", "createdAt", "id", "isQuote", "page", "userId" FROM "ReadingNote";
DROP TABLE "ReadingNote";
ALTER TABLE "new_ReadingNote" RENAME TO "ReadingNote";
CREATE UNIQUE INDEX "ReadingNote_clientId_key" ON "ReadingNote"("clientId");
CREATE INDEX "ReadingNote_userId_bookId_idx" ON "ReadingNote"("userId", "bookId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

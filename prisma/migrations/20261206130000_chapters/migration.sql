-- CreateTable
CREATE TABLE "BookChapters" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "total" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BookChapters_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BookChapters_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ChapterRead" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "chapter" INTEGER NOT NULL,
    "readAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChapterRead_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChapterRead_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- AlterTable
ALTER TABLE "ReadingNote" ADD COLUMN "chapter" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "BookChapters_userId_bookId_key" ON "BookChapters"("userId", "bookId");

-- CreateIndex
CREATE UNIQUE INDEX "ChapterRead_userId_bookId_chapter_key" ON "ChapterRead"("userId", "bookId", "chapter");

-- CreateIndex
CREATE INDEX "ChapterRead_userId_bookId_idx" ON "ChapterRead"("userId", "bookId");

-- CreateIndex
CREATE INDEX "ReadingNote_userId_bookId_chapter_idx" ON "ReadingNote"("userId", "bookId", "chapter");

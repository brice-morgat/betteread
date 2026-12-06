-- CreateTable
CREATE TABLE "GoodreadsSnapshot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "data" TEXT NOT NULL,
    "conflicts" TEXT,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "GoodreadsSnapshot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GoodreadsSnapshot_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "GoodreadsSnapshot_userId_bookId_key" ON "GoodreadsSnapshot"("userId", "bookId");


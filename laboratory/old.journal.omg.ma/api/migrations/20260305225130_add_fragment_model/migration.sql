/*
  Warnings:

  - You are about to drop the column `fragments` on the `Issue` table. All the data in the column will be lost.

*/
-- CreateTable
CREATE TABLE "Fragment" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "text" TEXT NOT NULL,
    "baseFont" TEXT NOT NULL,
    "font" TEXT NOT NULL,
    "fontRef" TEXT NOT NULL,
    "fontSize" REAL NOT NULL,
    "x" REAL NOT NULL,
    "y" REAL NOT NULL,
    "charSpacing" REAL NOT NULL,
    "wordSpacing" REAL NOT NULL,
    "width" REAL NOT NULL,
    "height" REAL NOT NULL,
    "page" INTEGER NOT NULL,
    "pageHeight" REAL NOT NULL,
    "color" TEXT NOT NULL,
    "symbol" INTEGER NOT NULL,
    "issue" INTEGER NOT NULL,
    CONSTRAINT "Fragment_symbol_fkey" FOREIGN KEY ("symbol") REFERENCES "Symbol" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Fragment_issue_fkey" FOREIGN KEY ("issue") REFERENCES "Issue" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Issue" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "number" TEXT NOT NULL,
    "date" DATETIME NOT NULL,
    "url" TEXT NOT NULL,
    "fingerprint" INTEGER,
    CONSTRAINT "Issue_fingerprint_fkey" FOREIGN KEY ("fingerprint") REFERENCES "Fingerprint" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Issue" ("createdAt", "date", "fingerprint", "id", "number", "updatedAt", "url") SELECT "createdAt", "date", "fingerprint", "id", "number", "updatedAt", "url" FROM "Issue";
DROP TABLE "Issue";
ALTER TABLE "new_Issue" RENAME TO "Issue";
CREATE UNIQUE INDEX "Issue_number_key" ON "Issue"("number");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

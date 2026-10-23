/*
  Warnings:

  - You are about to alter the column `fingerprint` on the `Issue` table. The data in that column could be lost. The data in that column will be cast from `Json` to `Int`.

*/
-- CreateTable
CREATE TABLE "Fingerprint" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "value" JSONB NOT NULL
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
    "fragments" JSONB,
    "fingerprint" INTEGER,
    CONSTRAINT "Issue_fingerprint_fkey" FOREIGN KEY ("fingerprint") REFERENCES "Fingerprint" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Issue" ("createdAt", "date", "fingerprint", "fragments", "id", "number", "updatedAt", "url") SELECT "createdAt", "date", "fingerprint", "fragments", "id", "number", "updatedAt", "url" FROM "Issue";
DROP TABLE "Issue";
ALTER TABLE "new_Issue" RENAME TO "Issue";
CREATE UNIQUE INDEX "Issue_number_key" ON "Issue"("number");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

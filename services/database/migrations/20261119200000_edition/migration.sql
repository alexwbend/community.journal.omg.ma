-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Issue" (
    "language" TEXT NOT NULL DEFAULT 'ar',
    "id" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "number" TEXT NOT NULL,
    "date" DATETIME NOT NULL,
    "url" TEXT NOT NULL,

    PRIMARY KEY ("language", "id")
);
INSERT INTO "new_Issue" ("createdAt", "date", "id", "number", "updatedAt", "url") SELECT "createdAt", "date", "id", "number", "updatedAt", "url" FROM "Issue";
DROP TABLE "Issue";
ALTER TABLE "new_Issue" RENAME TO "Issue";
CREATE UNIQUE INDEX "Issue_language_number_key" ON "Issue"("language", "number");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;


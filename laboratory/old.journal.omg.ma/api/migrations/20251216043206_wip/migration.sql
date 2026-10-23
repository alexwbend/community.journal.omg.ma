-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Fingerprint" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "value" TEXT NOT NULL
);
INSERT INTO "new_Fingerprint" ("createdAt", "id", "updatedAt", "value") SELECT "createdAt", "id", "updatedAt", "value" FROM "Fingerprint";
DROP TABLE "Fingerprint";
ALTER TABLE "new_Fingerprint" RENAME TO "Fingerprint";
CREATE UNIQUE INDEX "Fingerprint_value_key" ON "Fingerprint"("value");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

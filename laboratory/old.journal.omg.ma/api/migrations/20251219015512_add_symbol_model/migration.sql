-- CreateTable
CREATE TABLE "Symbol" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "value" TEXT NOT NULL,
    "fingerprint" INTEGER NOT NULL,
    CONSTRAINT "Symbol_fingerprint_fkey" FOREIGN KEY ("fingerprint") REFERENCES "Fingerprint" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Symbol_fingerprint_value_key" ON "Symbol"("fingerprint", "value");

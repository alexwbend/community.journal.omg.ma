-- CreateTable
CREATE TABLE "Historical" (
    "identifier" TEXT NOT NULL PRIMARY KEY,
    "document" TEXT NOT NULL,
    CONSTRAINT "Historical_document_fkey" FOREIGN KEY ("document") REFERENCES "Document" ("identifier") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Historical_document_key" ON "Historical"("document");

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Cursor" (
    "source" TEXT NOT NULL,
    "position" BIGINT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Cursor_pkey" PRIMARY KEY ("source")
);

-- CreateTable
CREATE TABLE "Issue" (
    "language" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "sourceId" INTEGER NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "url" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL,
    "change" JSONB,
    "changedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Issue_pkey" PRIMARY KEY ("language","number")
);

-- CreateTable
CREATE TABLE "Document" (
    "identifier" TEXT NOT NULL,
    "url" TEXT NOT NULL,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("identifier")
);

-- CreateTable
CREATE TABLE "Historical" (
    "identifier" TEXT NOT NULL,
    "document" TEXT NOT NULL,

    CONSTRAINT "Historical_pkey" PRIMARY KEY ("identifier")
);

-- CreateIndex
CREATE INDEX "Issue_language_date_idx" ON "Issue"("language", "date");

-- CreateIndex
CREATE INDEX "Issue_language_sourceId_idx" ON "Issue"("language", "sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "Historical_document_key" ON "Historical"("document");

-- AddForeignKey
ALTER TABLE "Historical" ADD CONSTRAINT "Historical_document_fkey" FOREIGN KEY ("document") REFERENCES "Document"("identifier") ON DELETE RESTRICT ON UPDATE CASCADE;


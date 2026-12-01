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
CREATE TABLE "Item" (
    "id" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "exampleState" TEXT NOT NULL DEFAULT 'pending',
    "exampleAttempts" INTEGER NOT NULL DEFAULT 0,
    "exampleError" TEXT,
    "exampleValue" TEXT,

    CONSTRAINT "Item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Issue" (
    "id" INTEGER NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'ar',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "number" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "url" TEXT NOT NULL,

    CONSTRAINT "Issue_pkey" PRIMARY KEY ("language","id")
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
CREATE INDEX "Item_exampleState_idx" ON "Item"("exampleState");

-- CreateIndex
CREATE UNIQUE INDEX "Issue_language_number_key" ON "Issue"("language", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Historical_document_key" ON "Historical"("document");

-- AddForeignKey
ALTER TABLE "Historical" ADD CONSTRAINT "Historical_document_fkey" FOREIGN KEY ("document") REFERENCES "Document"("identifier") ON DELETE RESTRICT ON UPDATE CASCADE;


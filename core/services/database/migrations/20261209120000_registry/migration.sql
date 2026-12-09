-- CreateTable
CREATE TABLE "SourceDocument" (
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "type" TEXT,
    "name" TEXT,
    "actor" TEXT,
    "status" TEXT NOT NULL,
    "pending" TEXT,
    "work" TEXT,
    "expression" TEXT,
    "language" TEXT,
    "date" DATE,
    "version" DATE,
    "number" TEXT,
    "title" TEXT,
    "url" TEXT,
    "file" TEXT,
    "seenAt" TIMESTAMP(3),
    "hash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourceDocument_pkey" PRIMARY KEY ("kind","key")
);

-- CreateIndex
CREATE INDEX "SourceDocument_type_name_idx" ON "SourceDocument"("type", "name");

-- CreateIndex
CREATE INDEX "SourceDocument_source_idx" ON "SourceDocument"("source");

-- CreateIndex
CREATE INDEX "SourceDocument_status_idx" ON "SourceDocument"("status");

-- CreateIndex
CREATE INDEX "SourceDocument_work_idx" ON "SourceDocument"("work");

-- CreateIndex
CREATE INDEX "SourceDocument_language_idx" ON "SourceDocument"("language");


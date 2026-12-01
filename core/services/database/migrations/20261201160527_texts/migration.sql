-- CreateTable
CREATE TABLE "Text" (
    "language" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "pdfStart" INTEGER,
    "pdfEnd" INTEGER,
    "located" TEXT,
    "lines" JSONB,
    "chars" INTEGER,
    "lineCount" INTEGER,
    "articles" INTEGER,
    "imagePages" INTEGER,
    "opening" TEXT,
    "closing" TEXT,
    "checks" TEXT[],
    "state" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "source" TEXT,
    "vision" BOOLEAN NOT NULL DEFAULT false,
    "seededAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Text_pkey" PRIMARY KEY ("language","number","position")
);

-- CreateIndex
CREATE INDEX "Text_language_number_idx" ON "Text"("language", "number");

-- CreateIndex
CREATE INDEX "Text_state_idx" ON "Text"("state");

-- CreateIndex
CREATE INDEX "Text_source_idx" ON "Text"("source");

-- AddForeignKey
ALTER TABLE "Text" ADD CONSTRAINT "Text_language_number_position_fkey" FOREIGN KEY ("language", "number", "position") REFERENCES "Entry"("language", "number", "position") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Text" ADD CONSTRAINT "Text_language_number_fkey" FOREIGN KEY ("language", "number") REFERENCES "Issue"("language", "number") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "Issue" ADD COLUMN     "indexAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "indexError" TEXT,
ADD COLUMN     "indexSource" TEXT,
ADD COLUMN     "indexState" TEXT NOT NULL DEFAULT 'pending',
ADD COLUMN     "indexedAt" TIMESTAMP(3),
ADD COLUMN     "printedFirst" INTEGER,
ADD COLUMN     "printedLast" INTEGER;

-- CreateTable
CREATE TABLE "Entry" (
    "language" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "section" TEXT,
    "type" TEXT NOT NULL,
    "issuer" TEXT,
    "textNumber" TEXT,
    "date" DATE,
    "hijriDate" TEXT,
    "title" TEXT,
    "printedStart" INTEGER NOT NULL,
    "printedEnd" INTEGER,
    "pageNote" TEXT,
    "raw" TEXT,
    "source" TEXT NOT NULL,
    "seededAt" TIMESTAMP(3),
    "flags" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Entry_pkey" PRIMARY KEY ("language","number","position")
);

-- CreateIndex
CREATE INDEX "Entry_language_number_idx" ON "Entry"("language", "number");

-- CreateIndex
CREATE INDEX "Entry_type_idx" ON "Entry"("type");

-- CreateIndex
CREATE INDEX "Entry_date_idx" ON "Entry"("date");

-- CreateIndex
CREATE INDEX "Issue_indexState_idx" ON "Issue"("indexState");

-- AddForeignKey
ALTER TABLE "Entry" ADD CONSTRAINT "Entry_language_number_fkey" FOREIGN KEY ("language", "number") REFERENCES "Issue"("language", "number") ON DELETE CASCADE ON UPDATE CASCADE;

